"""Unified dialect-clean database kernel for SQLite and PostgreSQL."""
from .dialect import (
    LOCKABLE_TABLES,
    insert_returning_id,
    is_postgres,
    lock_for_update,
    lock_row_for_update,
    placeholder,
    table_columns,
    table_exists,
)

__all__ = [
    "LOCKABLE_TABLES",
    "insert_returning_id",
    "is_postgres",
    "lock_for_update",
    "lock_row_for_update",
    "placeholder",
    "table_columns",
    "table_exists",
]
