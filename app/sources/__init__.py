"""Reusable external data-source framework."""

from .registry import REGISTRY, normalize_config, registry

__all__ = ["REGISTRY", "normalize_config", "registry"]
