"""Strict Pydantic schemas for all LLM requests and structured outputs.

Rules (AGENTS.md section 9):
- Amounts are rupee strings (code converts to integer paise).
- Unknown fields are null; never guess a payment source.
- Never accept history, balances, flatmate's real name, card/account numbers, or UPI IDs.
"""

from __future__ import annotations

import re
from typing import Literal, Optional

from pydantic import BaseModel, Field, field_validator

DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
YEAR_MONTH_RE = re.compile(r"^\d{4}-\d{2}$")
RUPEE_STR_RE = re.compile(r"^\d+(?:\.\d{1,2})?$")


class QuickAddRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=600)
    today: str = Field(..., description="Local YYYY-MM-DD date")
    categories: list[str] = Field(default_factory=list, max_length=40)
    apps: list[str] = Field(default_factory=list, max_length=40)
    sources: list[str] = Field(default_factory=list, max_length=40)

    @field_validator("today")
    @classmethod
    def validate_today(cls, v: str) -> str:
        if not DATE_RE.match(v):
            raise ValueError("today must be YYYY-MM-DD")
        return v

    @field_validator("text")
    @classmethod
    def strip_text(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("text cannot be empty")
        return cleaned


class QuickAddDraft(BaseModel):
    amount: Optional[str] = Field(
        default=None,
        description="Total amount as a plain rupee string (e.g. '420' or '1250.50'), or null if missing.",
    )
    merchant: Optional[str] = Field(
        default=None,
        description="Merchant or short purchase description (e.g. 'Zepto', 'Auto'), or null.",
    )
    category: Optional[str] = Field(
        default=None,
        description="Exact match from provided categories list, or null if uncertain.",
    )
    date: Optional[str] = Field(
        default=None,
        description="Local YYYY-MM-DD date resolved relative to today, or null if unspecified.",
    )
    paidBy: Optional[Literal["me", "flatmate"]] = Field(
        default=None,
        description="'me' or 'flatmate' if explicitly stated, otherwise null.",
    )
    app: Optional[str] = Field(
        default=None,
        description="Exact match from provided apps list, or null if uncertain.",
    )
    source: Optional[str] = Field(
        default=None,
        description="Exact match from provided sources list. NEVER guess a source; use null if not stated.",
    )
    splitMode: Optional[Literal["only_mine", "half", "partial"]] = Field(
        default=None,
        description="'only_mine', 'half', or 'partial' if indicated, else null.",
    )
    sharedAmount: Optional[str] = Field(
        default=None,
        description="For partial split only: shared portion S as plain rupee string, else null.",
    )

    @field_validator("amount", "sharedAmount")
    @classmethod
    def validate_rupee_str(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = v.strip().replace(",", "").replace("₹", "")
        if not cleaned:
            return None
        if not RUPEE_STR_RE.match(cleaned):
            return None
        return cleaned

    @field_validator("date")
    @classmethod
    def validate_date(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = v.strip()
        return cleaned if DATE_RE.match(cleaned) else None


class AskDataRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=300)
    today: str = Field(..., description="Local YYYY-MM-DD date")
    categories: list[str] = Field(default_factory=list, max_length=40)
    apps: list[str] = Field(default_factory=list, max_length=40)
    sources: list[str] = Field(default_factory=list, max_length=40)

    @field_validator("today")
    @classmethod
    def validate_today(cls, v: str) -> str:
        if not DATE_RE.match(v):
            raise ValueError("today must be YYYY-MM-DD")
        return v


AskMetric = Literal[
    "my_expense",
    "total_paid_by_me",
    "transaction_count",
    "flatmate_balance",
    "card_statement_total",
    "shared_items_count",
]


class AskDataQuery(BaseModel):
    metric: AskMetric = Field(
        description="One of the fixed supported metrics to compute locally."
    )
    dateFrom: Optional[str] = Field(
        default=None,
        description="Start local date YYYY-MM-DD (inclusive), or null.",
    )
    dateTo: Optional[str] = Field(
        default=None,
        description="End local date YYYY-MM-DD (inclusive), or null.",
    )
    statementMonth: Optional[str] = Field(
        default=None,
        description="Card statement month YYYY-MM for card_statement_total, or null.",
    )
    category: Optional[str] = Field(
        default=None,
        description="Exact match from provided categories list, or null.",
    )
    merchant: Optional[str] = Field(
        default=None,
        description="Merchant keyword if specifically asked (e.g. 'Zepto'), or null.",
    )
    app: Optional[str] = Field(
        default=None,
        description="Exact match from provided apps list, or null.",
    )
    source: Optional[str] = Field(
        default=None,
        description="Exact match from provided sources list, or null.",
    )
    paidBy: Optional[Literal["me", "flatmate"]] = Field(
        default=None,
        description="Filter by payer if requested, else null.",
    )
    splitOnly: Optional[bool] = Field(
        default=None,
        description="True if user asked specifically about shared/split expenses, else null.",
    )

    @field_validator("dateFrom", "dateTo")
    @classmethod
    def validate_optional_date(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = v.strip()
        return cleaned if DATE_RE.match(cleaned) else None

    @field_validator("statementMonth")
    @classmethod
    def validate_optional_ym(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = v.strip()
        return cleaned if YEAR_MONTH_RE.match(cleaned) else None


class CategoryTotal(BaseModel):
    category: str = Field(..., max_length=60)
    amountRupees: str = Field(..., max_length=24)


class InsightsRequest(BaseModel):
    month: str = Field(..., description="YYYY-MM")
    myExpenseRupees: str = Field(..., max_length=24)
    totalPaidByMeRupees: str = Field(..., max_length=24)
    budgetRupees: Optional[str] = Field(default=None, max_length=24)
    budgetLeftRupees: Optional[str] = Field(default=None, max_length=24)
    sharedBalanceDeltaRupees: str = Field(..., max_length=24)
    categoryTotals: list[CategoryTotal] = Field(default_factory=list, max_length=25)
    cardTotalCount: int = Field(default=0, ge=0, le=50)

    @field_validator("month")
    @classmethod
    def validate_month(cls, v: str) -> str:
        if not YEAR_MONTH_RE.match(v):
            raise ValueError("month must be YYYY-MM")
        return v


class InsightsResponse(BaseModel):
    notes: list[str] = Field(
        default_factory=list,
        max_length=5,
        description="3 to 4 concise, practical, neutral spending notes based only on the provided totals.",
    )


class RagChatTurn(BaseModel):
    role: Literal["user", "assistant"]
    text: str = Field(..., min_length=1, max_length=600)


class RagChatRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=500)
    today: str = Field(..., description="Local YYYY-MM-DD date")
    contextChunks: list[str] = Field(default_factory=list, max_length=24)
    history: list[RagChatTurn] = Field(default_factory=list, max_length=8)

    @field_validator("today")
    @classmethod
    def validate_rag_today(cls, v: str) -> str:
        if not DATE_RE.match(v):
            raise ValueError("today must be YYYY-MM-DD")
        return v

    @field_validator("question")
    @classmethod
    def strip_rag_question(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("question cannot be empty")
        return cleaned

    @field_validator("contextChunks")
    @classmethod
    def cap_chunks(cls, v: list[str]) -> list[str]:
        return [c.strip()[:600] for c in v if c and c.strip()][:24]


class RagChatResponse(BaseModel):
    answer: str = Field(..., description="Clear, direct answer grounded strictly in the provided context chunks.")
    highlights: list[str] = Field(
        default_factory=list,
        max_length=5,
        description="Up to 4 short factual bullet points with exact ₹ figures from the context.",
    )
    recommendations: list[str] = Field(
        default_factory=list,
        max_length=5,
        description="Up to 4 practical, personalized money-saving or budgeting recommendations.",
    )
