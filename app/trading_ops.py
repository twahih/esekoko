"""Control Centre Trading Operations & Liquidity Management router facade.

Routes and Pydantic schemas are organized into cohesive submodules under
`app.modules.trading.ops`. This module preserves the public `router` and
`register_trading_ops_routes` entrypoints for backward compatibility.
"""
from __future__ import annotations

from fastapi import APIRouter

from .modules.trading.ops import markets_router, orders_router, profiles_router
from .modules.trading.ops.markets import (
    configure_market_liquidity,
    list_liquidity_markets,
    market_liquidity_action,
    preview_liquidity,
    set_market_trading_limits,
    trading_audit_history,
    trading_risk_capacity,
)
from .modules.trading.ops.orders import (
    admin_cancel_order,
    admin_order_detail,
    admin_trade_detail,
    trading_overview,
)
from .modules.trading.ops.profiles import (
    assign_liquidity_profile,
    create_liquidity_profile,
    delete_liquidity_profile,
    duplicate_liquidity_profile,
    list_liquidity_profiles,
    set_liquidity_profile_status,
    update_liquidity_profile,
)
from .modules.trading.ops.schemas import (
    VALID_MODES,
    VALID_PROFILE_STATUSES,
    AdminCancelOrderBody,
    LiquidityAssignBody,
    LiquidityPreviewBody,
    LiquidityProfileCreate,
    LiquidityProfileStatusBody,
    LiquidityProfileUpdate,
    MarketActionBody,
    MarketLiquidityConfigBody,
    MarketTradingLimitsBody,
)

router = APIRouter()
router.include_router(orders_router)
router.include_router(profiles_router)
router.include_router(markets_router)


def register_trading_ops_routes(
    app,
    *,
    conn=None,
    settings=None,
    admin_roles=None,
    write_audit=None,
    ensure_maker_user=None,
) -> None:
    """Compatibility wrapper registering the stateless Trading Ops APIRouter."""
    app.include_router(router)


__all__ = [
    "router",
    "register_trading_ops_routes",
    "VALID_MODES",
    "VALID_PROFILE_STATUSES",
    "AdminCancelOrderBody",
    "LiquidityProfileCreate",
    "LiquidityProfileUpdate",
    "LiquidityProfileStatusBody",
    "LiquidityAssignBody",
    "MarketLiquidityConfigBody",
    "MarketActionBody",
    "MarketTradingLimitsBody",
    "LiquidityPreviewBody",
    "trading_overview",
    "admin_order_detail",
    "admin_cancel_order",
    "admin_trade_detail",
    "list_liquidity_profiles",
    "create_liquidity_profile",
    "update_liquidity_profile",
    "duplicate_liquidity_profile",
    "set_liquidity_profile_status",
    "delete_liquidity_profile",
    "assign_liquidity_profile",
    "list_liquidity_markets",
    "preview_liquidity",
    "configure_market_liquidity",
    "market_liquidity_action",
    "trading_risk_capacity",
    "set_market_trading_limits",
    "trading_audit_history",
]
