"""Pydantic schemas for multi-user auth and incremental sync (Phase 6)."""

from __future__ import annotations

import re
from typing import Literal, Optional

from pydantic import BaseModel, Field, field_validator

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
YM_RE = re.compile(r"^\d{4}-\d{2}$")
UPI_ID_RE = re.compile(r"^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9.-]{1,63}$")
QR_DATA_RE = re.compile(r"^data:image/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$")
MAX_QR_DATA_LEN = 180_000


class AuthCredentials(BaseModel):
    email: str = Field(..., min_length=3, max_length=255)
    password: str = Field(..., min_length=8, max_length=128)
    username: Optional[str] = Field(default=None, max_length=60)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, v: str) -> str:
        cleaned = v.strip().lower()
        if not EMAIL_RE.match(cleaned):
            raise ValueError("Enter a valid email address.")
        return cleaned

    @field_validator("username")
    @classmethod
    def normalize_username(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = v.strip()
        if not cleaned:
            return None
        if len(cleaned) < 2:
            raise ValueError("Username must be at least 2 characters.")
        if "@" in cleaned:
            raise ValueError("Username cannot contain '@'.")
        return cleaned


class LoginCredentials(BaseModel):
    email: str = Field(..., min_length=2, max_length=255)
    password: str = Field(..., min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_login_id(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Enter a valid email or username.")
        return cleaned


class UserPublic(BaseModel):
    id: str
    email: str
    username: Optional[str] = None
    csrfToken: str
    isAdmin: bool = False
    sessionToken: Optional[str] = None


class SyncPaymentSource(BaseModel):
    id: str = Field(..., min_length=1, max_length=64)
    name: str = Field(..., min_length=1, max_length=80)
    type: Literal["bank", "credit_card", "cash"]
    statementDay: Optional[int] = Field(default=None, ge=1, le=31)
    dueDay: Optional[int] = Field(default=None, ge=1, le=31)
    archived: bool = False
    createdAt: str = Field(..., min_length=1, max_length=40)
    updatedAt: str = Field(..., min_length=1, max_length=40)
    deletedAt: Optional[str] = Field(default=None, max_length=40)


class SyncPaymentApp(BaseModel):
    id: str = Field(..., min_length=1, max_length=64)
    name: str = Field(..., min_length=1, max_length=80)
    archived: bool = False
    createdAt: str = Field(..., min_length=1, max_length=40)
    updatedAt: str = Field(..., min_length=1, max_length=40)
    deletedAt: Optional[str] = Field(default=None, max_length=40)


class SyncCategory(BaseModel):
    id: str = Field(..., min_length=1, max_length=64)
    name: str = Field(..., min_length=1, max_length=80)
    monthlyLimitPaise: Optional[int] = Field(default=None, ge=1)
    archived: bool = False
    createdAt: str = Field(..., min_length=1, max_length=40)
    updatedAt: str = Field(..., min_length=1, max_length=40)
    deletedAt: Optional[str] = Field(default=None, max_length=40)


class SyncTransaction(BaseModel):
    id: str = Field(..., min_length=1, max_length=64)
    type: Literal["expense", "refund", "settlement", "transfer"]
    date: str
    amountPaise: int = Field(..., ge=0)
    merchant: str = Field(..., max_length=120)
    categoryId: Optional[str] = Field(default=None, max_length=64)
    paidBy: Literal["me", "flatmate"]
    appId: Optional[str] = Field(default=None, max_length=64)
    sourceId: Optional[str] = Field(default=None, max_length=64)
    splitMode: Literal["only_mine", "half", "partial"]
    sharedPaise: int = Field(..., ge=0)
    friendSharePaise: Optional[int] = Field(default=None, ge=0)
    statementOverride: Optional[str] = None
    refundOf: Optional[str] = Field(default=None, max_length=64)
    splitWithId: Optional[str] = Field(default=None, max_length=64)
    note: str = Field(default="", max_length=500)
    createdAt: str = Field(..., min_length=1, max_length=40)
    updatedAt: str = Field(..., min_length=1, max_length=40)
    deletedAt: Optional[str] = Field(default=None, max_length=40)

    @field_validator("date")
    @classmethod
    def check_date(cls, v: str) -> str:
        if not DATE_RE.match(v):
            raise ValueError("date must be YYYY-MM-DD")
        return v

    @field_validator("statementOverride")
    @classmethod
    def check_ym(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        if not YM_RE.match(v):
            raise ValueError("statementOverride must be YYYY-MM")
        return v


class SyncCardStatementMeta(BaseModel):
    id: str = Field(..., min_length=1, max_length=64)
    sourceId: str = Field(..., min_length=1, max_length=64)
    statementMonth: str
    dueDate: str
    updatedAt: str = Field(..., min_length=1, max_length=40)


class ScheduledReminderPrefsPayload(BaseModel):
    cardDueEnabled: bool = True
    recurringDueEnabled: bool = True
    fridaySettleEnabled: bool = False


class SyncSettingsPayload(BaseModel):
    monthlyBudgetPaise: Optional[int] = Field(default=None, ge=0)
    flatmateName: str = Field(default="Flatmate", min_length=1, max_length=60)
    theme: Literal["light", "dark", "system"] = "system"
    lastBackupAt: Optional[str] = Field(default=None, max_length=40)
    upiId: Optional[str] = Field(default=None, max_length=120)
    upiQrDataUrl: Optional[str] = Field(default=None, max_length=MAX_QR_DATA_LEN)
    scheduledReminders: Optional[ScheduledReminderPrefsPayload] = None
    updatedAt: str = Field(..., min_length=1, max_length=40)

    @field_validator("upiId")
    @classmethod
    def check_settings_upi(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = v.strip().lower()
        if not cleaned:
            return None
        if not UPI_ID_RE.match(cleaned):
            raise ValueError("Enter a valid UPI ID (e.g. name@ybl).")
        return cleaned

    @field_validator("upiQrDataUrl")
    @classmethod
    def check_settings_qr(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = v.strip()
        if not cleaned:
            return None
        if not QR_DATA_RE.match(cleaned):
            raise ValueError("QR image must be a compressed WebP, PNG, or JPEG data URL.")
        return cleaned


class SyncRecurringExpense(BaseModel):
    id: str = Field(..., min_length=1, max_length=64)
    name: str = Field(..., min_length=1, max_length=80)
    merchant: str = Field(..., min_length=1, max_length=120)
    amountPaise: int = Field(..., ge=1)
    categoryId: Optional[str] = Field(default=None, max_length=64)
    paidBy: Literal["me", "flatmate"]
    appId: Optional[str] = Field(default=None, max_length=64)
    sourceId: Optional[str] = Field(default=None, max_length=64)
    splitMode: Literal["only_mine", "half", "partial"]
    sharedPaise: int = Field(..., ge=0)
    frequency: Literal["monthly", "weekly", "yearly"]
    dayOfMonth: int = Field(..., ge=1, le=31)
    nextDueDate: str
    lastLoggedDate: Optional[str] = None
    note: str = Field(default="", max_length=500)
    active: bool = True
    createdAt: str = Field(..., min_length=1, max_length=40)
    updatedAt: str = Field(..., min_length=1, max_length=40)
    deletedAt: Optional[str] = Field(default=None, max_length=40)


class SyncSavingsGoal(BaseModel):
    id: str = Field(..., min_length=1, max_length=64)
    name: str = Field(..., min_length=1, max_length=80)
    targetPaise: int = Field(..., ge=1)
    savedPaise: int = Field(..., ge=0)
    targetDate: Optional[str] = None
    note: str = Field(default="", max_length=500)
    archived: bool = False
    createdAt: str = Field(..., min_length=1, max_length=40)
    updatedAt: str = Field(..., min_length=1, max_length=40)
    deletedAt: Optional[str] = Field(default=None, max_length=40)


class SyncPerson(BaseModel):
    id: str = Field(..., min_length=1, max_length=64)
    name: str = Field(..., min_length=1, max_length=80)
    email: Optional[str] = Field(default=None, max_length=255)
    upiId: Optional[str] = Field(default=None, max_length=120)
    upiQrDataUrl: Optional[str] = Field(default=None, max_length=MAX_QR_DATA_LEN)
    linkedUserId: Optional[str] = Field(default=None, max_length=64)
    connectionId: Optional[str] = Field(default=None, max_length=64)
    note: str = Field(default="", max_length=500)
    archived: bool = False
    createdAt: str = Field(..., min_length=1, max_length=40)
    updatedAt: str = Field(..., min_length=1, max_length=40)
    deletedAt: Optional[str] = Field(default=None, max_length=40)

    @field_validator("upiId")
    @classmethod
    def check_person_upi(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = v.strip().lower()
        if not cleaned:
            return None
        if not UPI_ID_RE.match(cleaned):
            raise ValueError("Enter a valid UPI ID (e.g. name@ybl).")
        return cleaned

    @field_validator("upiQrDataUrl")
    @classmethod
    def check_person_qr(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = v.strip()
        if not cleaned:
            return None
        if not QR_DATA_RE.match(cleaned):
            raise ValueError("QR image must be a compressed WebP, PNG, or JPEG data URL.")
        return cleaned


class SyncBundle(BaseModel):
    paymentSources: list[SyncPaymentSource] = Field(default_factory=list, max_length=500)
    paymentApps: list[SyncPaymentApp] = Field(default_factory=list, max_length=500)
    categories: list[SyncCategory] = Field(default_factory=list, max_length=500)
    transactions: list[SyncTransaction] = Field(default_factory=list, max_length=10000)
    cardStatementMeta: list[SyncCardStatementMeta] = Field(default_factory=list, max_length=2000)
    settings: Optional[SyncSettingsPayload] = None
    recurringExpenses: list[SyncRecurringExpense] = Field(default_factory=list, max_length=500)
    savingsGoals: list[SyncSavingsGoal] = Field(default_factory=list, max_length=500)
    people: list[SyncPerson] = Field(default_factory=list, max_length=500)


class SyncRequest(BaseModel):
    """Incremental sync request: sends changes since lastSyncAt and requests newer server changes."""

    since: Optional[str] = Field(default=None, max_length=40)
    changes: SyncBundle = Field(default_factory=SyncBundle)


class SyncResponse(BaseModel):
    serverTime: str
    appliedCount: int
    changes: SyncBundle


class HouseholdInviteRequest(BaseModel):
    partnerEmail: Optional[str] = Field(default=None, max_length=255)

    @field_validator("partnerEmail")
    @classmethod
    def clean_partner_email(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = v.strip().lower()
        if not cleaned:
            return None
        if not EMAIL_RE.match(cleaned):
            raise ValueError("Enter a valid email address.")
        return cleaned


class HouseholdAcceptRequest(BaseModel):
    inviteCode: Optional[str] = Field(default=None, max_length=16)
    connectionId: Optional[str] = Field(default=None, max_length=64)


class HouseholdConnectionPublic(BaseModel):
    id: str
    status: str
    inviteCode: str
    inviteEmail: Optional[str] = None
    partnerEmail: Optional[str] = None
    partnerUsername: Optional[str] = None
    partnerUserId: Optional[str] = None
    partnerUpiId: Optional[str] = None
    partnerUpiQrData: Optional[str] = None
    isInitiator: bool
    createdAt: str
    updatedAt: str


class HouseholdStatusResponse(BaseModel):
    active: Optional[HouseholdConnectionPublic] = None
    connections: list[HouseholdConnectionPublic] = Field(default_factory=list)
    pendingIncoming: list[HouseholdConnectionPublic] = Field(default_factory=list)
    pendingOutgoing: list[HouseholdConnectionPublic] = Field(default_factory=list)


class SharedEntryPayload(BaseModel):
    """Only basic shared expense details — NEVER card/bank/app/budget fields."""

    id: str = Field(..., min_length=1, max_length=64)
    connectionId: Optional[str] = Field(default=None, max_length=64)
    type: Literal["expense", "refund", "settlement"]
    date: str
    amountPaise: int = Field(..., ge=0)
    merchant: str = Field(..., max_length=120)
    categoryName: Optional[str] = Field(default=None, max_length=80)
    paidByUserId: str = Field(..., min_length=1, max_length=64)
    splitMode: Literal["only_mine", "half", "partial"]
    sharedPaise: int = Field(..., ge=0)
    note: str = Field(default="", max_length=500)
    createdAt: str = Field(..., min_length=1, max_length=40)
    updatedAt: str = Field(..., min_length=1, max_length=40)
    deletedAt: Optional[str] = Field(default=None, max_length=40)

    @field_validator("date")
    @classmethod
    def validate_date(cls, v: str) -> str:
        if not DATE_RE.match(v):
            raise ValueError("date must be YYYY-MM-DD")
        return v


class SharedEntryPublic(SharedEntryPayload):
    createdByUserId: str
    partnerUserId: str
    partnerEmail: Optional[str] = None
    partnerUsername: Optional[str] = None
    isMine: bool
    paidByMe: bool


class SharedSyncRequest(BaseModel):
    since: Optional[str] = Field(default=None, max_length=40)
    entries: list[SharedEntryPayload] = Field(default_factory=list, max_length=5000)


class SharedSyncResponse(BaseModel):
    serverTime: str
    appliedCount: int
    rejectedIds: list[str] = Field(default_factory=list)
    entries: list[SharedEntryPublic] = Field(default_factory=list)
