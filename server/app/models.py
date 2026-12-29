"""SQLAlchemy ORM models for multi-user accounts, sessions, and synced records.

Every user-owned table has a non-nullable indexed user_id foreign key with ON DELETE CASCADE
so account deletion cleanly removes all user data and every query filters by user_id.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import (
    Boolean,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from .database import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    username: Mapped[Optional[str]] = mapped_column(String(60), unique=True, index=True, nullable=True)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    is_admin: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    upi_id: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    upi_qr_data: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    reminder_prefs_json: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    last_scheduled_push_date: Mapped[Optional[str]] = mapped_column(String(10), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class UserSession(Base):
    __tablename__ = "user_sessions"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    csrf_token: Mapped[str] = mapped_column(String(64), nullable=False)
    device_label: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    last_used_at: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class SyncedPaymentSource(Base):
    __tablename__ = "payment_sources"
    __table_args__ = (UniqueConstraint("user_id", "id", name="uq_payment_sources_user_id"),)

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    type: Mapped[str] = mapped_column(String(20), nullable=False)
    statement_day: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    due_day: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    archived: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[str] = mapped_column(String(40), nullable=False)
    updated_at: Mapped[str] = mapped_column(String(40), index=True, nullable=False)
    deleted_at: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)


class SyncedPaymentApp(Base):
    __tablename__ = "payment_apps"
    __table_args__ = (UniqueConstraint("user_id", "id", name="uq_payment_apps_user_id"),)

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    archived: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[str] = mapped_column(String(40), nullable=False)
    updated_at: Mapped[str] = mapped_column(String(40), index=True, nullable=False)
    deleted_at: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)


class SyncedCategory(Base):
    __tablename__ = "categories"
    __table_args__ = (UniqueConstraint("user_id", "id", name="uq_categories_user_id"),)

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    monthly_limit_paise: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    archived: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[str] = mapped_column(String(40), nullable=False)
    updated_at: Mapped[str] = mapped_column(String(40), index=True, nullable=False)
    deleted_at: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)


class SyncedTransaction(Base):
    __tablename__ = "transactions"
    __table_args__ = (UniqueConstraint("user_id", "id", name="uq_transactions_user_id"),)

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    type: Mapped[str] = mapped_column(String(20), nullable=False)
    date: Mapped[str] = mapped_column(String(10), index=True, nullable=False)
    amount_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    merchant: Mapped[str] = mapped_column(String(120), nullable=False)
    category_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    paid_by: Mapped[str] = mapped_column(String(20), nullable=False)
    app_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    source_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    split_mode: Mapped[str] = mapped_column(String(20), nullable=False)
    shared_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    friend_share_paise: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    statement_override: Mapped[Optional[str]] = mapped_column(String(7), nullable=True)
    refund_of: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    split_with_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    note: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[str] = mapped_column(String(40), nullable=False)
    updated_at: Mapped[str] = mapped_column(String(40), index=True, nullable=False)
    deleted_at: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)


class SyncedCardStatementMeta(Base):
    __tablename__ = "card_statement_meta"
    __table_args__ = (UniqueConstraint("user_id", "id", name="uq_card_meta_user_id"),)

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    source_id: Mapped[str] = mapped_column(String(64), nullable=False)
    statement_month: Mapped[str] = mapped_column(String(7), nullable=False)
    due_date: Mapped[str] = mapped_column(String(10), nullable=False)
    updated_at: Mapped[str] = mapped_column(String(40), index=True, nullable=False)


class SyncedUserSettings(Base):
    __tablename__ = "user_settings"

    user_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    monthly_budget_paise: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    flatmate_name: Mapped[str] = mapped_column(String(60), default="Flatmate", nullable=False)
    theme: Mapped[str] = mapped_column(String(16), default="system", nullable=False)
    last_backup_at: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    updated_at: Mapped[str] = mapped_column(String(40), index=True, nullable=False)


class SyncedRecurringExpense(Base):
    __tablename__ = "recurring_expenses"
    __table_args__ = (UniqueConstraint("user_id", "id", name="uq_recurring_user_id"),)

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    merchant: Mapped[str] = mapped_column(String(120), nullable=False)
    amount_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    category_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    paid_by: Mapped[str] = mapped_column(String(20), nullable=False)
    app_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    source_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    split_mode: Mapped[str] = mapped_column(String(20), nullable=False)
    shared_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    frequency: Mapped[str] = mapped_column(String(20), nullable=False)
    day_of_month: Mapped[int] = mapped_column(Integer, nullable=False)
    next_due_date: Mapped[str] = mapped_column(String(10), nullable=False)
    last_logged_date: Mapped[Optional[str]] = mapped_column(String(10), nullable=True)
    note: Mapped[str] = mapped_column(Text, default="", nullable=False)
    active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[str] = mapped_column(String(40), nullable=False)
    updated_at: Mapped[str] = mapped_column(String(40), index=True, nullable=False)
    deleted_at: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)


class SyncedSavingsGoal(Base):
    __tablename__ = "savings_goals"
    __table_args__ = (UniqueConstraint("user_id", "id", name="uq_savings_goals_user_id"),)

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    target_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    saved_paise: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    target_date: Mapped[Optional[str]] = mapped_column(String(10), nullable=True)
    note: Mapped[str] = mapped_column(Text, default="", nullable=False)
    archived: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[str] = mapped_column(String(40), nullable=False)
    updated_at: Mapped[str] = mapped_column(String(40), index=True, nullable=False)
    deleted_at: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)


class SyncedPerson(Base):
    __tablename__ = "people"
    __table_args__ = (UniqueConstraint("user_id", "id", name="uq_people_user_id"),)

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    email: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    upi_id: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    upi_qr_data: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    linked_user_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    connection_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    note: Mapped[str] = mapped_column(Text, default="", nullable=False)
    archived: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[str] = mapped_column(String(40), nullable=False)
    updated_at: Mapped[str] = mapped_column(String(40), index=True, nullable=False)
    deleted_at: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)


class HouseholdConnection(Base):
    """1-to-1 flatmate link enabling Splitwise-style shared expense visibility."""

    __tablename__ = "household_connections"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_a_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    user_b_id: Mapped[Optional[str]] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=True
    )
    invite_email: Mapped[Optional[str]] = mapped_column(String(255), index=True, nullable=True)
    invite_code: Mapped[str] = mapped_column(String(16), unique=True, index=True, nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="pending", index=True, nullable=False)
    created_at: Mapped[str] = mapped_column(String(40), nullable=False)
    updated_at: Mapped[str] = mapped_column(String(40), index=True, nullable=False)


class SharedEntry(Base):
    """Shared split expenses/refunds/settlements visible ONLY to the two linked users.

    Never stores private fields (app_id, source_id, bank/card nicknames, budgets).
    Only created_by_user_id may update or soft-delete an entry.
    """

    __tablename__ = "shared_entries"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    connection_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("household_connections.id", ondelete="CASCADE"), index=True, nullable=False
    )
    created_by_user_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    paid_by_user_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    type: Mapped[str] = mapped_column(String(20), nullable=False)
    date: Mapped[str] = mapped_column(String(10), index=True, nullable=False)
    amount_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    merchant: Mapped[str] = mapped_column(String(120), nullable=False)
    category_name: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    split_mode: Mapped[str] = mapped_column(String(20), nullable=False)
    shared_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    note: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[str] = mapped_column(String(40), nullable=False)
    updated_at: Mapped[str] = mapped_column(String(40), index=True, nullable=False)
    deleted_at: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)


class PushSubscription(Base):
    """W3C Web Push subscription per user device (end-to-end encrypted via p256dh/auth)."""

    __tablename__ = "push_subscriptions"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    endpoint: Mapped[str] = mapped_column(Text, unique=True, nullable=False)
    p256dh: Mapped[str] = mapped_column(String(255), nullable=False)
    auth: Mapped[str] = mapped_column(String(255), nullable=False)
    user_agent: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    created_at: Mapped[str] = mapped_column(String(40), nullable=False)
    updated_at: Mapped[str] = mapped_column(String(40), nullable=False)


class SyncedGroup(Base):
    __tablename__ = "groups"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    members_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    archived: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[str] = mapped_column(String(40), nullable=False)
    updated_at: Mapped[str] = mapped_column(String(40), nullable=False)
    deleted_at: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)


class SyncedGroupEntry(Base):
    __tablename__ = "group_entries"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    group_id: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    type: Mapped[str] = mapped_column(String(20), nullable=False)
    date: Mapped[str] = mapped_column(String(10), nullable=False)
    title: Mapped[str] = mapped_column(String(120), nullable=False)
    amount_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    paid_by_member_id: Mapped[str] = mapped_column(String(64), nullable=False)
    split_mode: Mapped[str] = mapped_column(String(20), nullable=False)
    allocations_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    note: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[str] = mapped_column(String(40), nullable=False)
    updated_at: Mapped[str] = mapped_column(String(40), nullable=False)
    deleted_at: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
