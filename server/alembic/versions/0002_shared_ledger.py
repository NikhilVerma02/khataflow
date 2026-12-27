"""Add recurring_expenses, savings_goals, household_connections, and shared_entries tables.

Revision ID: 0002_shared_ledger
Revises: 0001_initial_schema
Create Date: 2026-12-26
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0002_shared_ledger"
down_revision = "0001_initial_schema"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "recurring_expenses",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column("user_id", sa.String(length=64), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("name", sa.String(length=80), nullable=False),
        sa.Column("merchant", sa.String(length=120), nullable=False),
        sa.Column("amount_paise", sa.Integer(), nullable=False),
        sa.Column("category_id", sa.String(length=64), nullable=True),
        sa.Column("paid_by", sa.String(length=20), nullable=False),
        sa.Column("app_id", sa.String(length=64), nullable=True),
        sa.Column("source_id", sa.String(length=64), nullable=True),
        sa.Column("split_mode", sa.String(length=20), nullable=False),
        sa.Column("shared_paise", sa.Integer(), nullable=False),
        sa.Column("frequency", sa.String(length=20), nullable=False),
        sa.Column("day_of_month", sa.Integer(), nullable=False),
        sa.Column("next_due_date", sa.String(length=10), nullable=False),
        sa.Column("last_logged_date", sa.String(length=10), nullable=True),
        sa.Column("note", sa.Text(), nullable=False, server_default=""),
        sa.Column("active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.String(length=40), nullable=False),
        sa.Column("updated_at", sa.String(length=40), nullable=False),
        sa.Column("deleted_at", sa.String(length=40), nullable=True),
    )
    op.create_index("ix_recurring_expenses_updated_at", "recurring_expenses", ["updated_at"])

    op.create_table(
        "savings_goals",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column("user_id", sa.String(length=64), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("name", sa.String(length=80), nullable=False),
        sa.Column("target_paise", sa.Integer(), nullable=False),
        sa.Column("saved_paise", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("target_date", sa.String(length=10), nullable=True),
        sa.Column("note", sa.Text(), nullable=False, server_default=""),
        sa.Column("archived", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.String(length=40), nullable=False),
        sa.Column("updated_at", sa.String(length=40), nullable=False),
        sa.Column("deleted_at", sa.String(length=40), nullable=True),
    )
    op.create_index("ix_savings_goals_updated_at", "savings_goals", ["updated_at"])

    op.create_table(
        "household_connections",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column("user_a_id", sa.String(length=64), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_b_id", sa.String(length=64), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=True),
        sa.Column("invite_email", sa.String(length=255), nullable=True),
        sa.Column("invite_code", sa.String(length=16), nullable=False, unique=True),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="pending"),
        sa.Column("created_at", sa.String(length=40), nullable=False),
        sa.Column("updated_at", sa.String(length=40), nullable=False),
    )
    op.create_index("ix_household_connections_invite_code", "household_connections", ["invite_code"], unique=True)
    op.create_index("ix_household_connections_invite_email", "household_connections", ["invite_email"])
    op.create_index("ix_household_connections_status", "household_connections", ["status"])

    op.create_table(
        "shared_entries",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column("connection_id", sa.String(length=64), sa.ForeignKey("household_connections.id", ondelete="CASCADE"), nullable=False),
        sa.Column("created_by_user_id", sa.String(length=64), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("paid_by_user_id", sa.String(length=64), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("type", sa.String(length=20), nullable=False),
        sa.Column("date", sa.String(length=10), nullable=False),
        sa.Column("amount_paise", sa.Integer(), nullable=False),
        sa.Column("merchant", sa.String(length=120), nullable=False),
        sa.Column("category_name", sa.String(length=80), nullable=True),
        sa.Column("split_mode", sa.String(length=20), nullable=False),
        sa.Column("shared_paise", sa.Integer(), nullable=False),
        sa.Column("note", sa.Text(), nullable=False, server_default=""),
        sa.Column("created_at", sa.String(length=40), nullable=False),
        sa.Column("updated_at", sa.String(length=40), nullable=False),
        sa.Column("deleted_at", sa.String(length=40), nullable=True),
    )
    op.create_index("ix_shared_entries_connection_id", "shared_entries", ["connection_id"])
    op.create_index("ix_shared_entries_updated_at", "shared_entries", ["updated_at"])


def downgrade() -> None:
    op.drop_table("shared_entries")
    op.drop_table("household_connections")
    op.drop_table("savings_goals")
    op.drop_table("recurring_expenses")
