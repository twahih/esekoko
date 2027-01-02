"""Unified dual-dialect baseline revision consolidating SQLite m001-m042 and pg.POSTGRES_SCHEMA.

Revision ID: 0001_esekoko_baseline
Revises:
Create Date: 2027-01-02
"""
from __future__ import annotations

revision = "0001_esekoko_baseline"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    from alembic import op
    from app import db_core, migrations as legacy_migrations, pg

    bind = op.get_bind()
    dialect = bind.dialect.name
    raw_con = bind.connection.driver_connection
    if dialect == "postgresql":
        pg.init_schema(raw_con)
    else:
        raw_con.executescript(db_core.SCHEMA)
        legacy_migrations.run(raw_con)


def downgrade() -> None:
    raise RuntimeError(
        "Downgrading past 0001_esekoko_baseline is disabled to protect append-only financial ledgers."
    )
