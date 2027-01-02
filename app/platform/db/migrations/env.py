"""Alembic environment script supporting both SQLite (batch mode) and PostgreSQL (`DATABASE_URL`)."""
from __future__ import annotations

import os
from logging.config import fileConfig

try:
    from alembic import context
    from sqlalchemy import engine_from_config, pool
except ImportError:  # pragma: no cover - stdlib-only container check
    context = None  # type: ignore[assignment]
    engine_from_config = None  # type: ignore[assignment]
    pool = None  # type: ignore[assignment]

from app.pg import dsn_from_env


def _resolve_database_url() -> str:
    env_url = dsn_from_env()
    if env_url:
        if env_url.startswith("postgres://"):
            env_url = env_url.replace("postgres://", "postgresql+psycopg://", 1)
        elif env_url.startswith("postgresql://") and "+psycopg" not in env_url:
            env_url = env_url.replace("postgresql://", "postgresql+psycopg://", 1)
        return env_url
    sqlite_path = os.getenv("ISOKO_DB", "isoko.db")
    return f"sqlite:///{sqlite_path}"


def run_migrations_offline() -> None:
    url = _resolve_database_url()
    context.configure(
        url=url,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        render_as_batch=url.startswith("sqlite:"),
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    cfg = context.config
    if cfg.config_file_name is not None:
        fileConfig(cfg.config_file_name)
    url = _resolve_database_url()
    cfg.set_main_option("sqlalchemy.url", url)
    connectable = engine_from_config(
        cfg.get_section(cfg.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )
    with connectable.connect() as connection:
        context.configure(
            connection=connection,
            render_as_batch=url.startswith("sqlite:"),
        )
        with context.begin_transaction():
            context.run_migrations()


if context is not None:
    if context.is_offline_mode():
        run_migrations_offline()
    else:
        run_migrations_online()
