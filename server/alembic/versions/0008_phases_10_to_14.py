"""Add session device metadata and group split tables (Phases 11 & 14).

Additive-only migration: never alters or deletes any existing user data.

Revision ID: 0008_phases_10_to_14
Revises: 0007_scheduled_push_and_upi
Create Date: 2026-12-29
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0008_phases_10_to_14"
down_revision = "0007_scheduled_push_and_upi"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    sess_cols = {c["name"] for c in inspector.get_columns("user_sessions")}
    with op.batch_alter_table("user_sessions") as batch_op:
        if "device_label" not in sess_cols:
            batch_op.add_column(sa.Column("device_label", sa.String(length=120), nullable=True))
        if "last_used_at" not in sess_cols:
            batch_op.add_column(sa.Column("last_used_at", sa.String(length=40), nullable=True))

    if not inspector.has_table("groups"):
        op.create_table(
            "groups",
            sa.Column("id", sa.String(length=64), nullable=False),
            sa.Column("user_id", sa.String(length=64), nullable=False),
            sa.Column("name", sa.String(length=80), nullable=False),
            sa.Column("description", sa.Text(), nullable=False, server_default=""),
            sa.Column("members_json", sa.Text(), nullable=False, server_default="[]"),
            sa.Column("archived", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column("created_at", sa.String(length=40), nullable=False),
            sa.Column("updated_at", sa.String(length=40), nullable=False),
            sa.Column("deleted_at", sa.String(length=40), nullable=True),
            sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id", "user_id"),
        )
        op.create_index("ix_groups_user_id", "groups", ["user_id"])

    if not inspector.has_table("group_entries"):
        op.create_table(
            "group_entries",
            sa.Column("id", sa.String(length=64), nullable=False),
            sa.Column("user_id", sa.String(length=64), nullable=False),
            sa.Column("group_id", sa.String(length=64), nullable=False),
            sa.Column("type", sa.String(length=20), nullable=False),
            sa.Column("date", sa.String(length=10), nullable=False),
            sa.Column("title", sa.String(length=120), nullable=False),
            sa.Column("amount_paise", sa.Integer(), nullable=False),
            sa.Column("paid_by_member_id", sa.String(length=64), nullable=False),
            sa.Column("split_mode", sa.String(length=20), nullable=False),
            sa.Column("allocations_json", sa.Text(), nullable=False, server_default="[]"),
            sa.Column("note", sa.Text(), nullable=False, server_default=""),
            sa.Column("created_at", sa.String(length=40), nullable=False),
            sa.Column("updated_at", sa.String(length=40), nullable=False),
            sa.Column("deleted_at", sa.String(length=40), nullable=True),
            sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id", "user_id"),
        )
        op.create_index("ix_group_entries_user_id", "group_entries", ["user_id"])
        op.create_index("ix_group_entries_group_id", "group_entries", ["group_id"])


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if inspector.has_table("group_entries"):
        op.drop_index("ix_group_entries_group_id", table_name="group_entries")
        op.drop_index("ix_group_entries_user_id", table_name="group_entries")
        op.drop_table("group_entries")
    if inspector.has_table("groups"):
        op.drop_index("ix_groups_user_id", table_name="groups")
        op.drop_table("groups")
    sess_cols = {c["name"] for c in inspector.get_columns("user_sessions")}
    with op.batch_alter_table("user_sessions") as batch_op:
        if "last_used_at" in sess_cols:
            batch_op.drop_column("last_used_at")
        if "device_label" in sess_cols:
            batch_op.drop_column("device_label")
