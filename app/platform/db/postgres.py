"""PostgreSQL (`psycopg_pool` + explicit `FOR UPDATE`) platform facade."""
from ...db_adapter import (
    is_pool_initialized,
    lock_rows_for_update,
    open_postgres_connection,
    pool_available,
    write_tx,
)
from ...pg import (
    POSTGRES_SCHEMA,
    connect,
    dsn_from_env,
    init_schema,
)

__all__ = [
    "POSTGRES_SCHEMA",
    "connect",
    "dsn_from_env",
    "init_schema",
    "is_pool_initialized",
    "lock_rows_for_update",
    "open_postgres_connection",
    "pool_available",
    "write_tx",
]
