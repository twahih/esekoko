"""Reusable liquidity profiles CRUD and bulk assignment routes."""
from __future__ import annotations

import time

from fastapi import APIRouter, Depends, HTTPException, Request

from .... import db_core as db, engine, liquidity
from ....config import Settings
from ....container import audit_admin as write_audit, get_db, get_settings, require_admin_roles
from ....nba_makers import ensure_maker_user
from .schemas import (
    VALID_MODES,
    VALID_PROFILE_STATUSES,
    LiquidityAssignBody,
    LiquidityProfileCreate,
    LiquidityProfileStatusBody,
    LiquidityProfileUpdate,
    slug_key,
    validate_prices,
)

router = APIRouter()


@router.get("/api/admin/v2/liquidity/profiles")
def list_liquidity_profiles(
    user=Depends(require_admin_roles("cap:trading_read")),
    con=Depends(get_db),
):
    liquidity.seed_default_profiles(con)
    rows = con.execute(
        "SELECT lp.*, "
        "(SELECT COUNT(*) FROM market_makers mm WHERE mm.profile_id=lp.id) AS assigned_markets, "
        "(SELECT COUNT(*) FROM market_makers mm WHERE mm.profile_id=lp.id AND mm.override_profile=1) AS overridden_markets "
        "FROM liquidity_profiles lp ORDER BY lp.is_default DESC, lp.category_scope, lp.name"
    ).fetchall()
    items = []
    for r in rows:
        item = dict(r)
        item["replenishment_enabled"] = bool(r["replenishment_enabled"])
        item["is_default"] = bool(r["is_default"])
        items.append(item)
    return {"profiles": items}


@router.post("/api/admin/v2/liquidity/profiles")
def create_liquidity_profile(
    body: LiquidityProfileCreate,
    request: Request,
    user=Depends(require_admin_roles("cap:liquidity_write")),
    con=Depends(get_db),
):
    mode = body.mode.strip().lower()
    status = body.status.strip().lower()
    if mode not in VALID_MODES:
        raise HTTPException(400, f"Mode must be one of: {', '.join(VALID_MODES)}")
    if status not in VALID_PROFILE_STATUSES:
        raise HTTPException(400, f"Status must be one of: {', '.join(VALID_PROFILE_STATUSES)}")
    validate_prices(body.default_fair_price, body.spread)
    key = slug_key(body.profile_key or body.name)
    scope = (body.category_scope or "all").strip().lower()
    now = time.time()
    req_id = getattr(request.state, "request_id", None)
    with db.tx(con):
        existing = con.execute(
            "SELECT id FROM liquidity_profiles WHERE profile_key=?", (key,)
        ).fetchone()
        if existing:
            raise HTTPException(409, f"A liquidity profile with key '{key}' already exists")
        if body.is_default:
            con.execute(
                "UPDATE liquidity_profiles SET is_default=0 WHERE lower(category_scope)=?",
                (scope,),
            )
        pid = con.execute(
            "INSERT INTO liquidity_profiles "
            "(profile_key, name, description, category_scope, mode, default_fair_price, "
            "spread, quote_size, max_order_size, inventory_cap, max_loss, "
            "replenishment_enabled, is_default, status, created_by, updated_by, created_at, updated_at) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (
                key, body.name.strip(), body.description.strip(), scope, mode,
                body.default_fair_price, body.spread, body.quote_size, body.max_order_size,
                body.inventory_cap, body.max_loss, int(body.replenishment_enabled),
                int(body.is_default), status, user["id"], user["id"], now, now,
            ),
        ).lastrowid
        after = dict(con.execute("SELECT * FROM liquidity_profiles WHERE id=?", (pid,)).fetchone())
        write_audit(
            con, user["id"], "liquidity-profile-created", "liquidity_profile", pid,
            {"profile_key": key, "category_scope": scope},
            reason=body.reason.strip(), after=after, request_id=req_id,
        )
    return {
        "profile": {
            **after,
            "replenishment_enabled": bool(after["replenishment_enabled"]),
            "is_default": bool(after["is_default"]),
        }
    }


@router.put("/api/admin/v2/liquidity/profiles/{profile_id}")
def update_liquidity_profile(
    profile_id: int,
    body: LiquidityProfileUpdate,
    request: Request,
    user=Depends(require_admin_roles("cap:liquidity_write")),
    con=Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    req_id = getattr(request.state, "request_id", None)
    with db.tx(con):
        row = con.execute("SELECT * FROM liquidity_profiles WHERE id=?", (profile_id,)).fetchone()
        if not row:
            raise HTTPException(404, "Liquidity profile not found")
        before = dict(row)
        name = body.name.strip() if body.name is not None else row["name"]
        desc = body.description.strip() if body.description is not None else row["description"]
        scope = body.category_scope.strip().lower() if body.category_scope is not None else row["category_scope"]
        mode = body.mode.strip().lower() if body.mode is not None else row["mode"]
        status = body.status.strip().lower() if body.status is not None else row["status"]
        fair = body.default_fair_price if body.default_fair_price is not None else row["default_fair_price"]
        spread = body.spread if body.spread is not None else row["spread"]
        qsize = body.quote_size if body.quote_size is not None else row["quote_size"]
        max_os = body.max_order_size if body.max_order_size is not None else row["max_order_size"]
        inv_cap = body.inventory_cap if body.inventory_cap is not None else row["inventory_cap"]
        max_loss = body.max_loss if body.max_loss is not None else row["max_loss"]
        repl = int(body.replenishment_enabled) if body.replenishment_enabled is not None else row["replenishment_enabled"]
        is_def = int(body.is_default) if body.is_default is not None else row["is_default"]
        if mode not in VALID_MODES:
            raise HTTPException(400, f"Mode must be one of: {', '.join(VALID_MODES)}")
        if status not in VALID_PROFILE_STATUSES:
            raise HTTPException(400, f"Status must be one of: {', '.join(VALID_PROFILE_STATUSES)}")
        validate_prices(fair, spread)
        if is_def:
            con.execute(
                "UPDATE liquidity_profiles SET is_default=0 WHERE lower(category_scope)=? AND id<>?",
                (scope, profile_id),
            )
        now = time.time()
        con.execute(
            "UPDATE liquidity_profiles SET name=?, description=?, category_scope=?, mode=?, "
            "default_fair_price=?, spread=?, quote_size=?, max_order_size=?, inventory_cap=?, "
            "max_loss=?, replenishment_enabled=?, is_default=?, status=?, updated_by=?, updated_at=? "
            "WHERE id=?",
            (
                name, desc, scope, mode, fair, spread, qsize, max_os, inv_cap, max_loss,
                repl, is_def, status, user["id"], now, profile_id,
            ),
        )
        propagated = 0
        if body.propagate and settings.mode != "real":
            targets = con.execute(
                "SELECT market_id FROM market_makers WHERE profile_id=? AND override_profile=0",
                (profile_id,),
            ).fetchall()
            maker_id = ensure_maker_user(con)
            for t in targets:
                con.execute(
                    "UPDATE market_makers SET spread=?, size=?, max_order_size=?, "
                    "inventory_cap=?, max_loss=?, mode=?, replenishment_enabled=?, "
                    "enabled=?, paused=?, updated_at=?, updated_by=? WHERE market_id=?",
                    (
                        spread, qsize, max_os, inv_cap, max_loss, mode, repl,
                        0 if status == "disabled" else 1, 1 if status == "paused" else 0,
                        now, user["id"], t["market_id"],
                    ),
                )
                propagated += 1
            liquidity.ensure_maker_bankroll(con, maker_id, db.post)
            for t in targets:
                engine.refresh_liquidity(con, t["market_id"], settings.fee_per_contract)
        after = dict(con.execute("SELECT * FROM liquidity_profiles WHERE id=?", (profile_id,)).fetchone())
        write_audit(
            con, user["id"], "liquidity-profile-updated", "liquidity_profile", profile_id,
            {"propagated_markets": propagated},
            reason=body.reason.strip(), before=before, after=after, request_id=req_id,
        )
    return {"profile": after, "propagated_markets": propagated}


@router.post("/api/admin/v2/liquidity/profiles/{profile_id}/duplicate")
def duplicate_liquidity_profile(
    profile_id: int,
    request: Request,
    user=Depends(require_admin_roles("cap:liquidity_write")),
    con=Depends(get_db),
):
    req_id = getattr(request.state, "request_id", None)
    with db.tx(con):
        row = con.execute("SELECT * FROM liquidity_profiles WHERE id=?", (profile_id,)).fetchone()
        if not row:
            raise HTTPException(404, "Liquidity profile not found")
        new_key = slug_key(f"{row['profile_key']}_copy_{int(time.time()) % 10000}")
        now = time.time()
        new_id = con.execute(
            "INSERT INTO liquidity_profiles "
            "(profile_key, name, description, category_scope, mode, default_fair_price, "
            "spread, quote_size, max_order_size, inventory_cap, max_loss, "
            "replenishment_enabled, is_default, status, created_by, updated_by, created_at, updated_at) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,0,'active',?,?,?,?)",
            (
                new_key, f"{row['name']} (Copy)", row["description"], row["category_scope"],
                row["mode"], row["default_fair_price"], row["spread"], row["quote_size"],
                row["max_order_size"], row["inventory_cap"], row["max_loss"],
                row["replenishment_enabled"], user["id"], user["id"], now, now,
            ),
        ).lastrowid
        after = dict(con.execute("SELECT * FROM liquidity_profiles WHERE id=?", (new_id,)).fetchone())
        write_audit(
            con, user["id"], "liquidity-profile-duplicated", "liquidity_profile", new_id,
            {"source_profile_id": profile_id},
            reason=f"Duplicated profile #{profile_id}", after=after, request_id=req_id,
        )
    return {"profile": after}


@router.post("/api/admin/v2/liquidity/profiles/{profile_id}/status")
def set_liquidity_profile_status(
    profile_id: int,
    body: LiquidityProfileStatusBody,
    request: Request,
    user=Depends(require_admin_roles("cap:liquidity_write")),
    con=Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    status = body.status.strip().lower()
    if status not in VALID_PROFILE_STATUSES:
        raise HTTPException(400, f"Status must be one of: {', '.join(VALID_PROFILE_STATUSES)}")
    req_id = getattr(request.state, "request_id", None)
    with db.tx(con):
        row = con.execute("SELECT * FROM liquidity_profiles WHERE id=?", (profile_id,)).fetchone()
        if not row:
            raise HTTPException(404, "Liquidity profile not found")
        before = dict(row)
        con.execute(
            "UPDATE liquidity_profiles SET status=?, updated_by=?, updated_at=? WHERE id=?",
            (status, user["id"], time.time(), profile_id),
        )
        affected = con.execute(
            "SELECT market_id FROM market_makers WHERE profile_id=? AND override_profile=0",
            (profile_id,),
        ).fetchall()
        for a in affected:
            engine.refresh_liquidity(con, a["market_id"], settings.fee_per_contract)
        after = dict(con.execute("SELECT * FROM liquidity_profiles WHERE id=?", (profile_id,)).fetchone())
        write_audit(
            con, user["id"], "liquidity-profile-status-changed", "liquidity_profile", profile_id,
            {"status": status, "affected_markets": len(affected)},
            reason=body.reason.strip(), before=before, after=after, request_id=req_id,
        )
    return {"profile": after, "affected_markets": len(affected)}


@router.delete("/api/admin/v2/liquidity/profiles/{profile_id}")
def delete_liquidity_profile(
    profile_id: int,
    request: Request,
    user=Depends(require_admin_roles("cap:liquidity_write")),
    con=Depends(get_db),
):
    req_id = getattr(request.state, "request_id", None)
    with db.tx(con):
        row = con.execute("SELECT * FROM liquidity_profiles WHERE id=?", (profile_id,)).fetchone()
        if not row:
            raise HTTPException(404, "Liquidity profile not found")
        used = con.execute(
            "SELECT COUNT(*) FROM market_makers WHERE profile_id=?", (profile_id,)
        ).fetchone()[0]
        if used > 0:
            raise HTTPException(409, f"Profile is still assigned to {used} market(s); reassign them first")
        con.execute("DELETE FROM liquidity_profiles WHERE id=?", (profile_id,))
        write_audit(
            con, user["id"], "liquidity-profile-deleted", "liquidity_profile", profile_id,
            {"profile_key": row["profile_key"]},
            reason=f"Deleted unused profile '{row['name']}'", before=dict(row), request_id=req_id,
        )
    return {"ok": True}


@router.post("/api/admin/v2/liquidity/profiles/assign")
def assign_liquidity_profile(
    body: LiquidityAssignBody,
    request: Request,
    user=Depends(require_admin_roles("cap:liquidity_write")),
    con=Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    if settings.mode == "real" and not body.dry_run:
        raise HTTPException(403, "Automated liquidity profiles are disabled in real-money mode")
    req_id = getattr(request.state, "request_id", None)
    with db.tx(con):
        prof = con.execute(
            "SELECT * FROM liquidity_profiles WHERE id=?", (body.profile_id,)
        ).fetchone()
        if not prof:
            raise HTTPException(404, "Liquidity profile not found")
        now = time.time()
        if body.scope == "market_ids":
            if not body.market_ids:
                raise HTTPException(400, "Provide at least one market ID")
            placeholders = ",".join("?" for _ in body.market_ids)
            candidates = con.execute(
                f"SELECT id, title, category, status FROM markets WHERE id IN ({placeholders}) ORDER BY id",
                body.market_ids,
            ).fetchall()
        elif body.scope == "category":
            if not body.category.strip():
                raise HTTPException(400, "Provide a category name")
            candidates = con.execute(
                "SELECT id, title, category, status FROM markets "
                "WHERE lower(category)=? AND status='open' AND closes_at>? ORDER BY id",
                (body.category.strip().lower(), now),
            ).fetchall()
        elif body.scope == "all_open":
            candidates = con.execute(
                "SELECT id, title, category, status FROM markets "
                "WHERE status='open' AND closes_at>? ORDER BY id",
                (now,),
            ).fetchall()
        else:
            raise HTTPException(400, "scope must be market_ids, category, or all_open")

        will_update = []
        skipped_override = []
        skipped_closed = []
        for m in candidates:
            if m["status"] != "open":
                skipped_closed.append({"market_id": m["id"], "title": m["title"], "reason": f"status={m['status']}"})
                continue
            mm = con.execute(
                "SELECT override_profile, profile_id FROM market_makers WHERE market_id=?",
                (m["id"],),
            ).fetchone()
            if mm and mm["override_profile"] and not body.override_existing:
                skipped_override.append({"market_id": m["id"], "title": m["title"], "reason": "manual override preserved"})
                continue
            will_update.append({"market_id": m["id"], "title": m["title"], "category": m["category"]})

        if body.dry_run:
            return {
                "dry_run": True,
                "profile": dict(prof),
                "will_update": will_update,
                "skipped_override": skipped_override,
                "skipped_closed": skipped_closed,
            }

        maker_id = ensure_maker_user(con)
        for item in will_update:
            existing_mm = con.execute(
                "SELECT fair_price FROM market_makers WHERE market_id=?",
                (item["market_id"],),
            ).fetchone()
            fair = (
                int(existing_mm["fair_price"])
                if existing_mm
                else liquidity.resolve_default_fair_price(
                    con, item["market_id"], fallback=int(prof["default_fair_price"])
                )
            )
            liquidity.upsert_market_maker(
                con,
                item["market_id"],
                maker_id,
                fair_price=fair,
                spread=int(prof["spread"]),
                size=int(prof["quote_size"]),
                inventory_cap=int(prof["inventory_cap"]),
                max_loss=int(prof["max_loss"]),
                profile_id=int(prof["id"]),
                mode=str(prof["mode"]),
                enabled=0 if prof["status"] == "disabled" else 1,
                paused=1 if prof["status"] == "paused" else 0,
                override_profile=0,
                max_order_size=prof["max_order_size"],
                replenishment_enabled=int(prof["replenishment_enabled"]),
                updated_by=user["id"],
            )
        liquidity.ensure_maker_bankroll(con, maker_id, db.post)
        for item in will_update:
            engine.refresh_liquidity(con, item["market_id"], settings.fee_per_contract)
        write_audit(
            con, user["id"], "liquidity-profile-bulk-assigned", "liquidity_profile", prof["id"],
            {
                "scope": body.scope,
                "category": body.category,
                "override_existing": body.override_existing,
                "updated_count": len(will_update),
                "skipped_override_count": len(skipped_override),
            },
            reason=body.reason.strip(),
            request_id=req_id,
        )
        return {
            "dry_run": False,
            "updated_count": len(will_update),
            "skipped_override": skipped_override,
            "skipped_closed": skipped_closed,
        }
