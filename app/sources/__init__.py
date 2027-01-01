"""Reusable external data-source framework & Rwanda supply adapters."""

from . import (
    api_football,
    base,
    bnr_fx,
    crosscheck,
    nisr_cpi,
    open_meteo,
    rpl_official,
    rse,
    runner,
    worldbank,
)
from .registry import REGISTRY, normalize_config, registry

__all__ = [
    "REGISTRY",
    "api_football",
    "base",
    "bnr_fx",
    "crosscheck",
    "nisr_cpi",
    "normalize_config",
    "open_meteo",
    "registry",
    "rpl_official",
    "rse",
    "runner",
    "worldbank",
]
