"""Unified Alembic migration baseline and idempotent legacy `schema_migrations` bridge."""
from .baseline import (
    BASELINE_REVISION,
    LEGACY_SCHEMA_VERSION,
    apply_baseline,
    current_alembic_version,
    stamp_legacy_sqlite_to_alembic,
)

__all__ = [
    "BASELINE_REVISION",
    "LEGACY_SCHEMA_VERSION",
    "apply_baseline",
    "current_alembic_version",
    "stamp_legacy_sqlite_to_alembic",
]
