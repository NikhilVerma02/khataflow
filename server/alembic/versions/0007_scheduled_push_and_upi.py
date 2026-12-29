"""Add per-user receive UPI/QR fields and scheduled push reminder tracking.

Additive-only migration: never alters or deletes any existing user data.

Revision ID: 0007_scheduled_push_and_upi
Revises: 0006_sync_people_and_split_with
Create Date: 2026-12-29
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0007_scheduled_push_and_upi"
down_revision = "0006_sync_people_and_split_with"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    user_cols = {c["name"] for c in inspector.get_columns("users")}
    with op.batch_alter_table("users") as batch_op:
        if "upi_id" not in user_cols:
            batch_op.add_column(sa.Column("upi_id", sa.String(length=120), nullable=True))
        if "upi_qr_data" not in user_cols:
            batch_op.add_column(sa.Column("upi_qr_data", sa.Text(), nullable=True))
        if "reminder_prefs_json" not in user_cols:
            batch_op.add_column(sa.Column("reminder_prefs_json", sa.Text(), nullable=True))
        if "last_scheduled_push_date" not in user_cols:
            batch_op.add_column(sa.Column("last_scheduled_push_date", sa.String(length=10), nullable=True))

    if inspector.has_table("people"):
        people_cols = {c["name"] for c in inspector.get_columns("people")}
        with op.batch_alter_table("people") as batch_op:
            if "upi_id" not in people_cols:
                batch_op.add_column(sa.Column("upi_id", sa.String(length=120), nullable=True))
            if "upi_qr_data" not in people_cols:
                batch_op.add_column(sa.Column("upi_qr_data", sa.Text(), nullable=True))


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    if inspector.has_table("people"):
        people_cols = {c["name"] for c in inspector.get_columns("people")}
        with op.batch_alter_table("people") as batch_op:
            if "upi_qr_data" in people_cols:
                batch_op.drop_column("upi_qr_data")
            if "upi_id" in people_cols:
                batch_op.drop_column("upi_id")

    user_cols = {c["name"] for c in inspector.get_columns("users")}
    with op.batch_alter_table("users") as batch_op:
        if "last_scheduled_push_date" in user_cols:
            batch_op.drop_column("last_scheduled_push_date")
        if "reminder_prefs_json" in user_cols:
            batch_op.drop_column("reminder_prefs_json")
        if "upi_qr_data" in user_cols:
            batch_op.drop_column("upi_qr_data")
        if "upi_id" in user_cols:
            batch_op.drop_column("upi_id")
