"""Add split_with_id to transactions and people sync table.

Additive-only migration: never alters or deletes any existing user data.

Revision ID: 0006_sync_people_and_split_with
Revises: 0005_user_username
Create Date: 2026-12-29
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0006_sync_people_and_split_with"
down_revision = "0005_user_username"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    tx_cols = {c["name"] for c in inspector.get_columns("transactions")}
    if "split_with_id" not in tx_cols:
        with op.batch_alter_table("transactions") as batch_op:
            batch_op.add_column(sa.Column("split_with_id", sa.String(length=64), nullable=True))

    if not inspector.has_table("people"):
        op.create_table(
            "people",
            sa.Column("id", sa.String(length=64), nullable=False),
            sa.Column("user_id", sa.String(length=64), nullable=False),
            sa.Column("name", sa.String(length=80), nullable=False),
            sa.Column("email", sa.String(length=255), nullable=True),
            sa.Column("linked_user_id", sa.String(length=64), nullable=True),
            sa.Column("connection_id", sa.String(length=64), nullable=True),
            sa.Column("note", sa.Text(), nullable=False, server_default=""),
            sa.Column("archived", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column("created_at", sa.String(length=40), nullable=False),
            sa.Column("updated_at", sa.String(length=40), nullable=False),
            sa.Column("deleted_at", sa.String(length=40), nullable=True),
            sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id", "user_id"),
            sa.UniqueConstraint("user_id", "id", name="uq_people_user_id"),
        )
        op.create_index("ix_people_user_id", "people", ["user_id"])
        op.create_index("ix_people_updated_at", "people", ["updated_at"])


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if inspector.has_table("people"):
        op.drop_index("ix_people_updated_at", table_name="people")
        op.drop_index("ix_people_user_id", table_name="people")
        op.drop_table("people")
    tx_cols = {c["name"] for c in inspector.get_columns("transactions")}
    if "split_with_id" in tx_cols:
        with op.batch_alter_table("transactions") as batch_op:
            batch_op.drop_column("split_with_id")
