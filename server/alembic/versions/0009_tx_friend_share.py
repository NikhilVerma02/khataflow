"""Add optional friend_share_paise column to transactions table for exact multi-member splits.

Additive-only migration: never alters or deletes any existing user data.

Revision ID: 0009_tx_friend_share
Revises: 0008_phases_10_to_14
Create Date: 2026-12-30
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0009_tx_friend_share"
down_revision = "0008_phases_10_to_14"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tx_cols = {c["name"] for c in inspector.get_columns("transactions")}
    if "friend_share_paise" not in tx_cols:
        with op.batch_alter_table("transactions") as batch_op:
            batch_op.add_column(sa.Column("friend_share_paise", sa.Integer(), nullable=True))


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tx_cols = {c["name"] for c in inspector.get_columns("transactions")}
    if "friend_share_paise" in tx_cols:
        with op.batch_alter_table("transactions") as batch_op:
            batch_op.drop_column("friend_share_paise")
