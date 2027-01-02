"""Request schemas and shared validation helpers for Trading Operations routes."""
from __future__ import annotations

import json
import re
import time
from typing import Any

from fastapi import HTTPException
from pydantic import BaseModel, Field

VALID_MODES = ("disabled", "manual", "automated", "hybrid")
VALID_PROFILE_STATUSES = ("active", "paused", "disabled")


class AdminCancelOrderBody(BaseModel):
    reason: str = Field(min_length=5, max_length=400)


class LiquidityProfileCreate(BaseModel):
    profile_key: str = Field(default="", max_length=64)
    name: str = Field(min_length=2, max_length=120)
    description: str = Field(default="", max_length=400)
    category_scope: str = Field(default="all", max_length=64)
    mode: str = Field(default="automated")
    default_fair_price: int = Field(default=50, ge=2, le=98)
    spread: int = Field(default=6, ge=2, le=98)
    quote_size: int = Field(default=20, ge=1, le=10000)
    max_order_size: int | None = Field(default=20, ge=1, le=10000)
    inventory_cap: int = Field(default=200, ge=1, le=100000)
    max_loss: int = Field(default=10000, ge=1, le=100_000_000)
    replenishment_enabled: bool = True
    is_default: bool = False
    status: str = Field(default="active")
    reason: str = Field(default="Created liquidity profile", max_length=400)


class LiquidityProfileUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    description: str | None = Field(default=None, max_length=400)
    category_scope: str | None = Field(default=None, max_length=64)
    mode: str | None = None
    default_fair_price: int | None = Field(default=None, ge=2, le=98)
    spread: int | None = Field(default=None, ge=2, le=98)
    quote_size: int | None = Field(default=None, ge=1, le=10000)
    max_order_size: int | None = Field(default=None, ge=1, le=10000)
    inventory_cap: int | None = Field(default=None, ge=1, le=100000)
    max_loss: int | None = Field(default=None, ge=1, le=100_000_000)
    replenishment_enabled: bool | None = None
    is_default: bool | None = None
    status: str | None = None
    propagate: bool = False
    reason: str = Field(default="Updated liquidity profile", max_length=400)


class LiquidityProfileStatusBody(BaseModel):
    status: str
    reason: str = Field(min_length=5, max_length=400)


class LiquidityAssignBody(BaseModel):
    profile_id: int
    scope: str = Field(default="market_ids")  # market_ids | category | all_open
    category: str = Field(default="")
    market_ids: list[int] = Field(default_factory=list)
    override_existing: bool = False
    dry_run: bool = False
    reason: str = Field(default="Bulk liquidity profile assignment", max_length=400)


class MarketLiquidityConfigBody(BaseModel):
    profile_id: int | None = None
    mode: str = Field(default="hybrid")
    enabled: bool = True
    paused: bool = False
    override_profile: bool = True
    fair_price: int = Field(default=50, ge=2, le=98)
    spread: int = Field(default=6, ge=2, le=98)
    size: int = Field(default=20, ge=1, le=10000)
    max_order_size: int | None = Field(default=None, ge=1, le=10000)
    inventory_cap: int = Field(default=200, ge=1, le=100000)
    max_loss: int = Field(default=10000, ge=1, le=100_000_000)
    replenishment_enabled: bool = True
    reason: str = Field(default="Updated market liquidity configuration", max_length=400)


class MarketActionBody(BaseModel):
    reason: str = Field(default="Operator liquidity action", max_length=400)


class MarketTradingLimitsBody(BaseModel):
    max_order_size: int | None = Field(default=None, ge=1, le=10000)
    halt_reason: str = Field(default="", max_length=240)
    reason: str = Field(min_length=5, max_length=400)


class LiquidityPreviewBody(BaseModel):
    market_id: int | None = None
    fair_price: int = Field(default=50, ge=2, le=98)
    spread: int = Field(default=6, ge=2, le=98)
    size: int = Field(default=20, ge=1, le=10000)
    max_order_size: int | None = Field(default=None, ge=1, le=10000)
    inventory_cap: int = Field(default=200, ge=1, le=100000)
    max_loss: int = Field(default=10000, ge=1, le=100_000_000)


def slug_key(value: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", value.strip().lower()).strip("_")
    return slug[:60] or f"profile_{int(time.time())}"


def validate_prices(fair_price: int, spread: int) -> None:
    yes_bid = fair_price - spread // 2
    no_bid = 100 - fair_price - (spread - spread // 2)
    if not 1 <= yes_bid <= 99 or not 1 <= no_bid <= 99 or yes_bid + no_bid >= 100:
        raise HTTPException(400, "Fair price and spread must leave a positive spread inside 1..99 RWF")


def safe_json_load(raw: str | None) -> Any:
    if not raw:
        return None
    try:
        return json.loads(raw)
    except Exception:
        return raw
