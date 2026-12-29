"""Admin Console API: full permanent CRUD over users and ALL tables.

Security guarantees:
- Every endpoint requires a valid HttpOnly session cookie AND `user.is_admin == True`.
- Every state-changing endpoint (POST/PATCH/PUT/DELETE) enforces double-submit CSRF token.
- Hard deletes remove rows permanently from the database (no soft-delete leftovers).
- Admin password is always stored as an Argon2id hash, bootstrapped from env vars.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import APIRouter, Cookie, Depends, Header, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import and_, delete, func, inspect, or_, select, text
from sqlalchemy.orm import Session

from .auth import (
    CSRF_HEADER_NAME,
    SESSION_COOKIE_NAME,
    extract_session_token,
    hash_password,
    hash_session_token,
    verify_csrf,
)
from .config import ServerSettings
from .database import get_db_session
from .models import (
    HouseholdConnection,
    SharedEntry,
    SyncedCardStatementMeta,
    SyncedCategory,
    SyncedPaymentApp,
    SyncedPaymentSource,
    SyncedRecurringExpense,
    SyncedSavingsGoal,
    SyncedTransaction,
    SyncedUserSettings,
    User,
    UserSession,
)


def _iso_now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _row_to_dict(obj: Any) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for col in obj.__table__.columns:
        val = getattr(obj, col.name)
        if isinstance(val, datetime):
            out[col.name] = _ensure_utc(val).isoformat().replace("+00:00", "Z")
        else:
            out[col.name] = val
    return out


def ensure_admin_user(session_factory, username: str, password: str) -> None:
    """Idempotently ensures `users.is_admin` exists (for legacy dev DBs) and promotes/creates admin."""
    clean_user = username.strip().lower()
    if not clean_user or not password:
        return

    with session_factory() as db:
        bind = db.get_bind()
        cols = {c["name"] for c in inspect(bind).get_columns("users")}
        if "is_admin" not in cols:
            db.execute(text("ALTER TABLE users ADD COLUMN is_admin BOOLEAN NOT NULL DEFAULT FALSE"))
            db.commit()
        if "username" not in cols:
            db.execute(text("ALTER TABLE users ADD COLUMN username VARCHAR(60)"))
            db.commit()
        for col_name, col_ddl in (
            ("upi_id", "VARCHAR(120)"),
            ("upi_qr_data", "TEXT"),
            ("reminder_prefs_json", "TEXT"),
            ("last_scheduled_push_date", "VARCHAR(10)"),
        ):
            if col_name not in cols:
                db.execute(text(f"ALTER TABLE users ADD COLUMN {col_name} {col_ddl}"))
                db.commit()
        if inspect(bind).has_table("transactions"):
            tx_cols = {c["name"] for c in inspect(bind).get_columns("transactions")}
            if "split_with_id" not in tx_cols:
                db.execute(text("ALTER TABLE transactions ADD COLUMN split_with_id VARCHAR(64)"))
                db.commit()
            if "friend_share_paise" not in tx_cols:
                db.execute(text("ALTER TABLE transactions ADD COLUMN friend_share_paise INTEGER"))
                db.commit()
        if inspect(bind).has_table("people"):
            p_cols = {c["name"] for c in inspect(bind).get_columns("people")}
            if "upi_id" not in p_cols:
                db.execute(text("ALTER TABLE people ADD COLUMN upi_id VARCHAR(120)"))
                db.commit()
            if "upi_qr_data" not in p_cols:
                db.execute(text("ALTER TABLE people ADD COLUMN upi_qr_data TEXT"))
                db.commit()
        if inspect(bind).has_table("user_sessions"):
            s_cols = {c["name"] for c in inspect(bind).get_columns("user_sessions")}
            if "device_label" not in s_cols:
                db.execute(text("ALTER TABLE user_sessions ADD COLUMN device_label VARCHAR(120)"))
                db.commit()
            if "last_used_at" not in s_cols:
                db.execute(text("ALTER TABLE user_sessions ADD COLUMN last_used_at VARCHAR(40)"))
                db.commit()

        existing = db.execute(select(User).where(User.email == clean_user)).scalar_one_or_none()
        now = datetime.now(timezone.utc)
        if existing:
            changed = False
            if not existing.is_admin:
                existing.is_admin = True
                changed = True
            if not existing.password_hash:
                existing.password_hash = hash_password(password)
                changed = True
            if changed:
                existing.updated_at = now
                db.commit()
        else:
            db.add(
                User(
                    id=f"admin-{uuid.uuid4().hex[:12]}",
                    email=clean_user,
                    password_hash=hash_password(password),
                    is_admin=True,
                    created_at=now,
                    updated_at=now,
                )
            )
            db.commit()


TABLE_MODELS: dict[str, type[Any]] = {
    "transactions": SyncedTransaction,
    "shared_entries": SharedEntry,
    "household_connections": HouseholdConnection,
    "payment_sources": SyncedPaymentSource,
    "payment_apps": SyncedPaymentApp,
    "categories": SyncedCategory,
    "recurring_expenses": SyncedRecurringExpense,
    "savings_goals": SyncedSavingsGoal,
    "card_statement_meta": SyncedCardStatementMeta,
    "user_settings": SyncedUserSettings,
}

COMPOSITE_USER_TABLES = {
    "transactions",
    "payment_sources",
    "payment_apps",
    "categories",
    "recurring_expenses",
    "savings_goals",
    "card_statement_meta",
}

NON_EDITABLE_FIELDS = {"id", "user_id", "created_at", "password_hash"}


class AdminCreateUserPayload(BaseModel):
    email: str = Field(..., min_length=2, max_length=255)
    password: str = Field(..., min_length=6, max_length=128)
    isAdmin: bool = False


class AdminUpdateUserPayload(BaseModel):
    email: Optional[str] = Field(default=None, min_length=2, max_length=255)
    password: Optional[str] = Field(default=None, min_length=6, max_length=128)
    isAdmin: Optional[bool] = None


class AdminPurgeAllPayload(BaseModel):
    confirm: str


def _hard_delete_user_data(db: Session, user_id: str) -> int:
    """Permanently removes ALL data rows owned by/linked to a user."""
    deleted = 0
    for model in (
        SyncedTransaction,
        SyncedCardStatementMeta,
        SyncedPaymentSource,
        SyncedPaymentApp,
        SyncedCategory,
        SyncedRecurringExpense,
        SyncedSavingsGoal,
        SyncedUserSettings,
    ):
        res = db.execute(delete(model).where(model.user_id == user_id))
        deleted += res.rowcount or 0

    # Delete shared entries & connections involving this user
    conn_ids = (
        db.execute(
            select(HouseholdConnection.id).where(
                or_(
                    HouseholdConnection.user_a_id == user_id,
                    HouseholdConnection.user_b_id == user_id,
                )
            )
        )
        .scalars()
        .all()
    )
    if conn_ids:
        res_se = db.execute(
            delete(SharedEntry).where(
                or_(
                    SharedEntry.connection_id.in_(conn_ids),
                    SharedEntry.created_by_user_id == user_id,
                    SharedEntry.paid_by_user_id == user_id,
                )
            )
        )
        deleted += res_se.rowcount or 0
        res_hc = db.execute(delete(HouseholdConnection).where(HouseholdConnection.id.in_(conn_ids)))
        deleted += res_hc.rowcount or 0
    else:
        res_se = db.execute(
            delete(SharedEntry).where(
                or_(
                    SharedEntry.created_by_user_id == user_id,
                    SharedEntry.paid_by_user_id == user_id,
                )
            )
        )
        deleted += res_se.rowcount or 0

    return deleted


def build_admin_router(_settings: ServerSettings, session_factory) -> APIRouter:
    router = APIRouter(prefix="/api/admin", tags=["admin"])

    def db_dep():
        yield from get_db_session(session_factory)

    def require_admin(
        kf_session: Optional[str] = Cookie(default=None, alias=SESSION_COOKIE_NAME),
        authorization: Optional[str] = Header(default=None, alias="Authorization"),
        db: Session = Depends(db_dep),
    ) -> tuple[User, UserSession]:
        raw_token = extract_session_token(kf_session, authorization)
        if not raw_token:
            raise HTTPException(
                status_code=401,
                detail={"code": "unauthenticated", "message": "Please sign in as admin."},
            )
        sess = db.execute(
            select(UserSession).where(UserSession.token_hash == hash_session_token(raw_token))
        ).scalar_one_or_none()
        if not sess or _ensure_utc(sess.expires_at) <= datetime.now(timezone.utc):
            raise HTTPException(
                status_code=401,
                detail={"code": "session_expired", "message": "Session expired. Please sign in again."},
            )
        user = db.execute(select(User).where(User.id == sess.user_id)).scalar_one_or_none()
        if not user or not user.is_admin:
            raise HTTPException(
                status_code=403,
                detail={"code": "forbidden", "message": "Admin access required."},
            )
        return user, sess

    def require_admin_csrf(
        x_csrf_token: Optional[str] = Header(default=None, alias=CSRF_HEADER_NAME),
        current: tuple[User, UserSession] = Depends(require_admin),
    ) -> tuple[User, UserSession]:
        _user, sess = current
        if not verify_csrf(x_csrf_token, sess.csrf_token):
            raise HTTPException(
                status_code=403,
                detail={"code": "csrf_invalid", "message": "Invalid or missing CSRF token."},
            )
        return current

    @router.get("/overview")
    def overview(
        _admin: tuple[User, UserSession] = Depends(require_admin),
        db: Session = Depends(db_dep),
    ) -> dict[str, int]:
        def cnt(model) -> int:
            return int(db.execute(select(func.count()).select_from(model)).scalar_one() or 0)

        return {
            "users": cnt(User),
            "sessions": cnt(UserSession),
            "transactions": cnt(SyncedTransaction),
            "sharedEntries": cnt(SharedEntry),
            "connections": cnt(HouseholdConnection),
            "paymentSources": cnt(SyncedPaymentSource),
            "paymentApps": cnt(SyncedPaymentApp),
            "categories": cnt(SyncedCategory),
            "recurringExpenses": cnt(SyncedRecurringExpense),
            "savingsGoals": cnt(SyncedSavingsGoal),
        }

    @router.get("/users")
    def list_users(
        _admin: tuple[User, UserSession] = Depends(require_admin),
        db: Session = Depends(db_dep),
    ) -> dict[str, list[dict[str, Any]]]:
        users = db.execute(select(User).order_by(User.created_at.desc())).scalars().all()
        rows: list[dict[str, Any]] = []
        for u in users:
            tx_cnt = int(
                db.execute(
                    select(func.count()).select_from(SyncedTransaction).where(SyncedTransaction.user_id == u.id)
                ).scalar_one()
                or 0
            )
            se_cnt = int(
                db.execute(
                    select(func.count())
                    .select_from(SharedEntry)
                    .where(
                        or_(
                            SharedEntry.created_by_user_id == u.id,
                            SharedEntry.paid_by_user_id == u.id,
                        )
                    )
                ).scalar_one()
                or 0
            )
            conn_cnt = int(
                db.execute(
                    select(func.count())
                    .select_from(HouseholdConnection)
                    .where(
                        or_(
                            HouseholdConnection.user_a_id == u.id,
                            HouseholdConnection.user_b_id == u.id,
                        )
                    )
                ).scalar_one()
                or 0
            )
            rows.append(
                {
                    "id": u.id,
                    "email": u.email,
                    "username": u.username,
                    "isAdmin": bool(u.is_admin),
                    "createdAt": _ensure_utc(u.created_at).isoformat().replace("+00:00", "Z"),
                    "updatedAt": _ensure_utc(u.updated_at).isoformat().replace("+00:00", "Z"),
                    "transactionCount": tx_cnt,
                    "sharedEntryCount": se_cnt,
                    "connectionCount": conn_cnt,
                }
            )
        return {"users": rows}

    @router.post("/users", status_code=201)
    def create_user(
        payload: AdminCreateUserPayload,
        _admin: tuple[User, UserSession] = Depends(require_admin_csrf),
        db: Session = Depends(db_dep),
    ) -> dict[str, Any]:
        clean = payload.email.strip().lower()
        if not clean or " " in clean:
            raise HTTPException(status_code=400, detail={"code": "invalid_email", "message": "Enter a valid email or username."})
        existing = db.execute(select(User).where(User.email == clean)).scalar_one_or_none()
        if existing:
            raise HTTPException(status_code=409, detail={"code": "exists", "message": "That email/username already exists."})
        now = datetime.now(timezone.utc)
        user = User(
            id=str(uuid.uuid4()),
            email=clean,
            password_hash=hash_password(payload.password),
            is_admin=payload.isAdmin,
            created_at=now,
            updated_at=now,
        )
        db.add(user)
        db.commit()
        return {
            "id": user.id,
            "email": user.email,
            "isAdmin": bool(user.is_admin),
            "createdAt": _ensure_utc(user.created_at).isoformat().replace("+00:00", "Z"),
        }

    @router.patch("/users/{user_id}")
    def update_user(
        user_id: str,
        payload: AdminUpdateUserPayload,
        admin: tuple[User, UserSession] = Depends(require_admin_csrf),
        db: Session = Depends(db_dep),
    ) -> dict[str, Any]:
        admin_user, _sess = admin
        user = db.execute(select(User).where(User.id == user_id)).scalar_one_or_none()
        if not user:
            raise HTTPException(status_code=404, detail={"code": "not_found", "message": "User not found."})
        if payload.email is not None:
            clean = payload.email.strip().lower()
            if not clean or " " in clean:
                raise HTTPException(status_code=400, detail={"code": "invalid_email", "message": "Invalid email or username."})
            conflict = db.execute(
                select(User).where(and_(User.email == clean, User.id != user_id))
            ).scalar_one_or_none()
            if conflict:
                raise HTTPException(status_code=409, detail={"code": "exists", "message": "Email/username already taken."})
            user.email = clean
        if payload.password:
            user.password_hash = hash_password(payload.password)
        if payload.isAdmin is not None:
            if user.id == admin_user.id and not payload.isAdmin:
                raise HTTPException(
                    status_code=400,
                    detail={"code": "self_demote", "message": "You cannot remove your own admin role."},
                )
            user.is_admin = payload.isAdmin
        user.updated_at = datetime.now(timezone.utc)
        db.commit()
        return {
            "id": user.id,
            "email": user.email,
            "isAdmin": bool(user.is_admin),
        }

    @router.delete("/users/{user_id}")
    def delete_user_permanently(
        user_id: str,
        admin: tuple[User, UserSession] = Depends(require_admin_csrf),
        db: Session = Depends(db_dep),
    ) -> dict[str, Any]:
        admin_user, _sess = admin
        if user_id == admin_user.id:
            raise HTTPException(
                status_code=400,
                detail={"code": "self_delete", "message": "Cannot delete your own active admin account."},
            )
        user = db.execute(select(User).where(User.id == user_id)).scalar_one_or_none()
        if not user:
            raise HTTPException(status_code=404, detail={"code": "not_found", "message": "User not found."})
        deleted_records = _hard_delete_user_data(db, user_id)
        db.execute(delete(UserSession).where(UserSession.user_id == user_id))
        db.delete(user)
        db.commit()
        return {"ok": True, "deletedUserId": user_id, "deletedRecords": deleted_records}

    @router.delete("/users/{user_id}/purge-data")
    def purge_user_data(
        user_id: str,
        _admin: tuple[User, UserSession] = Depends(require_admin_csrf),
        db: Session = Depends(db_dep),
    ) -> dict[str, Any]:
        user = db.execute(select(User).where(User.id == user_id)).scalar_one_or_none()
        if not user:
            raise HTTPException(status_code=404, detail={"code": "not_found", "message": "User not found."})
        deleted_records = _hard_delete_user_data(db, user_id)
        db.commit()
        return {"ok": True, "userId": user_id, "deletedRecords": deleted_records}

    @router.get("/tables/{table}")
    def list_table_rows(
        table: str,
        userId: Optional[str] = Query(default=None),
        limit: int = Query(default=300, ge=1, le=1000),
        _admin: tuple[User, UserSession] = Depends(require_admin),
        db: Session = Depends(db_dep),
    ) -> dict[str, Any]:
        model = TABLE_MODELS.get(table)
        if not model:
            raise HTTPException(status_code=404, detail={"code": "unknown_table", "message": f"Unknown table '{table}'."})

        stmt = select(model)
        if userId:
            if table == "household_connections":
                stmt = stmt.where(or_(model.user_a_id == userId, model.user_b_id == userId))
            elif table == "shared_entries":
                stmt = stmt.where(or_(model.created_by_user_id == userId, model.paid_by_user_id == userId))
            else:
                stmt = stmt.where(model.user_id == userId)

        if hasattr(model, "updated_at"):
            stmt = stmt.order_by(model.updated_at.desc())
        rows = db.execute(stmt.limit(limit)).scalars().all()

        # Enrich with user email map for readable UI display
        users = db.execute(select(User.id, User.email)).all()
        user_emails = {uid: uemail for uid, uemail in users}

        return {
            "table": table,
            "rows": [_row_to_dict(r) for r in rows],
            "userEmails": user_emails,
        }

    @router.post("/tables/{table}", status_code=201)
    def create_table_row(
        table: str,
        payload: dict[str, Any],
        _admin: tuple[User, UserSession] = Depends(require_admin_csrf),
        db: Session = Depends(db_dep),
    ) -> dict[str, Any]:
        model = TABLE_MODELS.get(table)
        if not model:
            raise HTTPException(status_code=404, detail={"code": "unknown_table", "message": f"Unknown table '{table}'."})
        valid_cols = {c.name for c in model.__table__.columns}
        data = {k: v for k, v in payload.items() if k in valid_cols}
        now = _iso_now()
        if "id" in valid_cols and not data.get("id"):
            data["id"] = str(uuid.uuid4())
        if "created_at" in valid_cols and not data.get("created_at"):
            data["created_at"] = now
        if "updated_at" in valid_cols and not data.get("updated_at"):
            data["updated_at"] = now
        try:
            obj = model(**data)
            db.add(obj)
            db.commit()
            db.refresh(obj)
            return {"row": _row_to_dict(obj)}
        except Exception as exc:
            db.rollback()
            raise HTTPException(status_code=400, detail={"code": "create_failed", "message": str(exc)}) from exc

    @router.put("/tables/{table}/{record_id}")
    def update_table_row(
        table: str,
        record_id: str,
        payload: dict[str, Any],
        userId: Optional[str] = Query(default=None),
        _admin: tuple[User, UserSession] = Depends(require_admin_csrf),
        db: Session = Depends(db_dep),
    ) -> dict[str, Any]:
        model = TABLE_MODELS.get(table)
        if not model:
            raise HTTPException(status_code=404, detail={"code": "unknown_table", "message": f"Unknown table '{table}'."})

        if table == "user_settings":
            obj = db.execute(select(model).where(model.user_id == record_id)).scalar_one_or_none()
        elif table in COMPOSITE_USER_TABLES and userId:
            obj = db.execute(
                select(model).where(and_(model.id == record_id, model.user_id == userId))
            ).scalar_one_or_none()
        else:
            obj = db.execute(select(model).where(model.id == record_id)).scalar_one_or_none()

        if not obj:
            raise HTTPException(status_code=404, detail={"code": "not_found", "message": "Record not found."})

        valid_cols = {c.name for c in model.__table__.columns}
        for key, value in payload.items():
            if key in valid_cols and key not in NON_EDITABLE_FIELDS:
                setattr(obj, key, value)
        if hasattr(obj, "updated_at"):
            obj.updated_at = _iso_now()
        try:
            db.commit()
            db.refresh(obj)
            return {"row": _row_to_dict(obj)}
        except Exception as exc:
            db.rollback()
            raise HTTPException(status_code=400, detail={"code": "update_failed", "message": str(exc)}) from exc

    @router.delete("/tables/{table}/{record_id}")
    def delete_table_row_permanently(
        table: str,
        record_id: str,
        userId: Optional[str] = Query(default=None),
        _admin: tuple[User, UserSession] = Depends(require_admin_csrf),
        db: Session = Depends(db_dep),
    ) -> dict[str, Any]:
        model = TABLE_MODELS.get(table)
        if not model:
            raise HTTPException(status_code=404, detail={"code": "unknown_table", "message": f"Unknown table '{table}'."})

        if table == "user_settings":
            stmt = delete(model).where(model.user_id == record_id)
        elif table in COMPOSITE_USER_TABLES and userId:
            stmt = delete(model).where(and_(model.id == record_id, model.user_id == userId))
        else:
            stmt = delete(model).where(model.id == record_id)

        res = db.execute(stmt)
        if (res.rowcount or 0) == 0:
            raise HTTPException(status_code=404, detail={"code": "not_found", "message": "Record not found."})
        db.commit()
        return {"ok": True, "table": table, "deletedId": record_id}

    @router.delete("/purge-all")
    def purge_all_data(
        payload: AdminPurgeAllPayload,
        admin: tuple[User, UserSession] = Depends(require_admin_csrf),
        db: Session = Depends(db_dep),
    ) -> dict[str, Any]:
        if payload.confirm != "DELETE_ALL":
            raise HTTPException(
                status_code=400,
                detail={"code": "confirm_required", "message": 'Send confirm="DELETE_ALL" to wipe all data.'},
            )
        admin_user, _sess = admin
        counts: dict[str, int] = {}
        for name in (
            "shared_entries",
            "household_connections",
            "transactions",
            "card_statement_meta",
            "payment_sources",
            "payment_apps",
            "categories",
            "recurring_expenses",
            "savings_goals",
            "user_settings",
        ):
            model = TABLE_MODELS[name]
            res = db.execute(delete(model))
            counts[name] = res.rowcount or 0

        # Delete all non-admin user sessions & users permanently
        db.execute(delete(UserSession).where(UserSession.user_id != admin_user.id))
        res_u = db.execute(delete(User).where(User.id != admin_user.id))
        counts["users"] = res_u.rowcount or 0
        db.commit()
        return {"ok": True, "deletedCounts": counts}

    return router
