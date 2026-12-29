"""Multi-user authentication, full incremental sync, export, and account deletion routes.

Security guarantees:
- Argon2id password hashing (never plaintext or weak hashes).
- Opaque HttpOnly session cookie (hashed with SHA-256 in DB).
- CSRF protection via double-submit X-CSRF-Token header on every state-changing route.
- Rate limiting on register, login, and sync.
- EVERY database query strictly filters by authenticated user_id.
"""

from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import APIRouter, Cookie, Depends, Header, HTTPException, Request, Response
from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session

from .auth import (
    CSRF_HEADER_NAME,
    SESSION_COOKIE_NAME,
    clear_session_cookies,
    extract_session_token,
    generate_csrf_token,
    generate_session_token,
    hash_password,
    hash_session_token,
    session_expiry,
    set_session_cookies,
    verify_csrf,
    verify_password,
)
from .config import ServerSettings
from .database import get_db_session
from .models import (
    PushSubscription,
    SyncedCardStatementMeta,
    SyncedCategory,
    SyncedPaymentApp,
    SyncedPaymentSource,
    SyncedPerson,
    SyncedRecurringExpense,
    SyncedSavingsGoal,
    SyncedTransaction,
    SyncedUserSettings,
    User,
    UserSession,
)
from .security import SlidingWindowRateLimiter
from .sync_schemas import (
    AuthCredentials,
    LoginCredentials,
    ScheduledReminderPrefsPayload,
    SyncBundle,
    SyncCardStatementMeta,
    SyncCategory,
    SyncPaymentApp,
    SyncPaymentSource,
    SyncPerson,
    SyncRecurringExpense,
    SyncRequest,
    SyncResponse,
    SyncSavingsGoal,
    SyncSettingsPayload,
    SyncTransaction,
    UserPublic,
)


def _iso_now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _describe_device(user_agent: Optional[str]) -> str:
    ua = (user_agent or "").lower()
    browser = (
        "Edge"
        if "edg/" in ua
        else "Chrome"
        if "chrome" in ua
        else "Firefox"
        if "firefox" in ua
        else "Safari"
        if "safari" in ua
        else "Browser"
    )
    os_name = (
        "Android"
        if "android" in ua
        else "iPhone/iPad"
        if ("iphone" in ua or "ipad" in ua)
        else "Windows"
        if "windows" in ua
        else "macOS"
        if "mac os" in ua
        else "Linux"
        if "linux" in ua
        else "Device"
    )
    return f"{browser} on {os_name}"


def build_sync_router(settings: ServerSettings, session_factory) -> APIRouter:
    router = APIRouter()
    auth_limiter = SlidingWindowRateLimiter(max_requests=settings.auth_rate_limit_rpm, window_seconds=60.0)
    sync_limiter = SlidingWindowRateLimiter(max_requests=max(20, settings.rate_limit_rpm * 2), window_seconds=60.0)

    def db_dep():
        yield from get_db_session(session_factory)

    def enforce_rate(request: Request, limiter: SlidingWindowRateLimiter) -> None:
        key = request.client.host if request.client else "unknown"
        allowed, retry_after = limiter.allow(key)
        if not allowed:
            raise HTTPException(
                status_code=429,
                detail={"code": "rate_limited", "message": "Too many attempts. Please wait a moment."},
                headers={"Retry-After": str(retry_after)},
            )

    def get_current_session(
        kf_session: Optional[str] = Cookie(default=None, alias=SESSION_COOKIE_NAME),
        authorization: Optional[str] = Header(default=None, alias="Authorization"),
        db: Session = Depends(db_dep),
    ) -> tuple[User, UserSession]:
        raw_token = extract_session_token(kf_session, authorization)
        if not raw_token:
            raise HTTPException(
                status_code=401,
                detail={"code": "unauthenticated", "message": "Please sign in."},
            )
        token_hash = hash_session_token(raw_token)
        sess = db.execute(
            select(UserSession).where(UserSession.token_hash == token_hash)
        ).scalar_one_or_none()
        if not sess or _ensure_utc(sess.expires_at) <= datetime.now(timezone.utc):
            raise HTTPException(
                status_code=401,
                detail={"code": "session_expired", "message": "Session expired. Please sign in again."},
            )
        user = db.execute(select(User).where(User.id == sess.user_id)).scalar_one_or_none()
        if not user:
            raise HTTPException(status_code=401, detail={"code": "unauthenticated", "message": "Please sign in."})

        # Sliding session renewal: auto-extend expiry when > 1 day has elapsed so active devices stay logged in
        now = datetime.now(timezone.utc)
        target_exp = session_expiry(settings.session_days)
        if (target_exp - _ensure_utc(sess.expires_at)).total_seconds() > 86400:
            sess.expires_at = target_exp
            sess.created_at = _ensure_utc(sess.created_at)
            db.commit()

        return user, sess

    def require_csrf(
        x_csrf_token: Optional[str] = Header(default=None, alias=CSRF_HEADER_NAME),
        current: tuple[User, UserSession] = Depends(get_current_session),
    ) -> tuple[User, UserSession]:
        _user, sess = current
        if not verify_csrf(x_csrf_token, sess.csrf_token):
            raise HTTPException(
                status_code=403,
                detail={"code": "csrf_invalid", "message": "Invalid or missing CSRF token."},
            )
        return current

    def create_session_response(
        user: User,
        response: Response,
        db: Session,
        user_agent: Optional[str] = None,
    ) -> UserPublic:
        raw_token = generate_session_token()
        csrf_token = generate_csrf_token()
        sess = UserSession(
            id=str(uuid.uuid4()),
            user_id=user.id,
            token_hash=hash_session_token(raw_token),
            csrf_token=csrf_token,
            device_label=_describe_device(user_agent),
            last_used_at=_iso_now(),
            expires_at=session_expiry(settings.session_days),
        )
        db.add(sess)
        db.commit()
        set_session_cookies(
            response,
            raw_session_token=raw_token,
            csrf_token=csrf_token,
            secure=settings.cookie_secure,
            max_age_days=settings.session_days,
            samesite=settings.cookie_samesite,
        )
        return UserPublic(
            id=user.id,
            email=user.email,
            username=user.username,
            csrfToken=csrf_token,
            isAdmin=bool(user.is_admin),
            sessionToken=raw_token,
        )

    def fetch_user_bundle(user_id: str, since: Optional[str], db: Session) -> SyncBundle:
        def filter_clause(model):
            if since:
                return and_(model.user_id == user_id, model.updated_at > since)
            return model.user_id == user_id

        user_row = db.execute(select(User).where(User.id == user_id)).scalar_one_or_none()
        parsed_prefs: Optional[ScheduledReminderPrefsPayload] = None
        if user_row and user_row.reminder_prefs_json:
            try:
                parsed_prefs = ScheduledReminderPrefsPayload.model_validate(
                    json.loads(user_row.reminder_prefs_json)
                )
            except Exception:
                parsed_prefs = None

        sources = db.execute(select(SyncedPaymentSource).where(filter_clause(SyncedPaymentSource))).scalars().all()
        apps = db.execute(select(SyncedPaymentApp).where(filter_clause(SyncedPaymentApp))).scalars().all()
        cats = db.execute(select(SyncedCategory).where(filter_clause(SyncedCategory))).scalars().all()
        txs = db.execute(select(SyncedTransaction).where(filter_clause(SyncedTransaction))).scalars().all()
        metas = db.execute(select(SyncedCardStatementMeta).where(filter_clause(SyncedCardStatementMeta))).scalars().all()
        user_settings = db.execute(
            select(SyncedUserSettings).where(filter_clause(SyncedUserSettings))
        ).scalar_one_or_none()
        recurring = db.execute(
            select(SyncedRecurringExpense).where(filter_clause(SyncedRecurringExpense))
        ).scalars().all()
        goals = db.execute(
            select(SyncedSavingsGoal).where(filter_clause(SyncedSavingsGoal))
        ).scalars().all()
        people = db.execute(
            select(SyncedPerson).where(filter_clause(SyncedPerson))
        ).scalars().all()

        return SyncBundle(
            paymentSources=[
                SyncPaymentSource(
                    id=s.id,
                    name=s.name,
                    type=s.type,  # type: ignore[arg-type]
                    statementDay=s.statement_day,
                    dueDay=s.due_day,
                    archived=s.archived,
                    createdAt=s.created_at,
                    updatedAt=s.updated_at,
                    deletedAt=s.deleted_at,
                )
                for s in sources
            ],
            paymentApps=[
                SyncPaymentApp(
                    id=a.id,
                    name=a.name,
                    archived=a.archived,
                    createdAt=a.created_at,
                    updatedAt=a.updated_at,
                    deletedAt=a.deleted_at,
                )
                for a in apps
            ],
            categories=[
                SyncCategory(
                    id=c.id,
                    name=c.name,
                    monthlyLimitPaise=c.monthly_limit_paise,
                    archived=c.archived,
                    createdAt=c.created_at,
                    updatedAt=c.updated_at,
                    deletedAt=c.deleted_at,
                )
                for c in cats
            ],
            transactions=[
                SyncTransaction(
                    id=t.id,
                    type=t.type,  # type: ignore[arg-type]
                    date=t.date,
                    amountPaise=t.amount_paise,
                    merchant=t.merchant,
                    categoryId=t.category_id,
                    paidBy=t.paid_by,  # type: ignore[arg-type]
                    appId=t.app_id,
                    sourceId=t.source_id,
                    splitMode=t.split_mode,  # type: ignore[arg-type]
                    sharedPaise=t.shared_paise,
                    friendSharePaise=t.friend_share_paise,
                    statementOverride=t.statement_override,
                    refundOf=t.refund_of,
                    splitWithId=t.split_with_id,
                    note=t.note,
                    createdAt=t.created_at,
                    updatedAt=t.updated_at,
                    deletedAt=t.deleted_at,
                )
                for t in txs
            ],
            cardStatementMeta=[
                SyncCardStatementMeta(
                    id=m.id,
                    sourceId=m.source_id,
                    statementMonth=m.statement_month,
                    dueDate=m.due_date,
                    updatedAt=m.updated_at,
                )
                for m in metas
            ],
            settings=(
                SyncSettingsPayload(
                    monthlyBudgetPaise=user_settings.monthly_budget_paise,
                    flatmateName=user_settings.flatmate_name,
                    theme=user_settings.theme,  # type: ignore[arg-type]
                    lastBackupAt=user_settings.last_backup_at,
                    upiId=user_row.upi_id if user_row else None,
                    upiQrDataUrl=user_row.upi_qr_data if user_row else None,
                    scheduledReminders=parsed_prefs,
                    updatedAt=user_settings.updated_at,
                )
                if user_settings
                else None
            ),
            recurringExpenses=[
                SyncRecurringExpense(
                    id=r.id,
                    name=r.name,
                    merchant=r.merchant,
                    amountPaise=r.amount_paise,
                    categoryId=r.category_id,
                    paidBy=r.paid_by,  # type: ignore[arg-type]
                    appId=r.app_id,
                    sourceId=r.source_id,
                    splitMode=r.split_mode,  # type: ignore[arg-type]
                    sharedPaise=r.shared_paise,
                    frequency=r.frequency,  # type: ignore[arg-type]
                    dayOfMonth=r.day_of_month,
                    nextDueDate=r.next_due_date,
                    lastLoggedDate=r.last_logged_date,
                    note=r.note,
                    active=r.active,
                    createdAt=r.created_at,
                    updatedAt=r.updated_at,
                    deletedAt=r.deleted_at,
                )
                for r in recurring
            ],
            savingsGoals=[
                SyncSavingsGoal(
                    id=g.id,
                    name=g.name,
                    targetPaise=g.target_paise,
                    savedPaise=g.saved_paise,
                    targetDate=g.target_date,
                    note=g.note,
                    archived=g.archived,
                    createdAt=g.created_at,
                    updatedAt=g.updated_at,
                    deletedAt=g.deleted_at,
                )
                for g in goals
            ],
            people=[
                SyncPerson(
                    id=p.id,
                    name=p.name,
                    email=p.email,
                    upiId=p.upi_id,
                    upiQrDataUrl=p.upi_qr_data,
                    linkedUserId=p.linked_user_id,
                    connectionId=p.connection_id,
                    note=p.note,
                    archived=p.archived,
                    createdAt=p.created_at,
                    updatedAt=p.updated_at,
                    deletedAt=p.deleted_at,
                )
                for p in people
            ],
        )

    @router.post("/api/auth/register", response_model=UserPublic, status_code=201)
    def register(
        payload: AuthCredentials,
        request: Request,
        response: Response,
        db: Session = Depends(db_dep),
    ) -> UserPublic:
        enforce_rate(request, auth_limiter)
        existing = db.execute(select(User).where(User.email == payload.email)).scalar_one_or_none()
        if existing:
            raise HTTPException(
                status_code=409,
                detail={"code": "email_exists", "message": "An account with this email already exists."},
            )
        if payload.username:
            dup_name = db.execute(
                select(User).where(func.lower(User.username) == payload.username.lower())
            ).scalar_one_or_none()
            if dup_name:
                raise HTTPException(
                    status_code=409,
                    detail={"code": "username_exists", "message": "That username is already taken. Try another one."},
                )
        user = User(
            id=str(uuid.uuid4()),
            email=payload.email,
            username=payload.username,
            password_hash=hash_password(payload.password),
        )
        db.add(user)
        db.commit()
        return create_session_response(user, response, db, request.headers.get("user-agent"))

    @router.post("/api/auth/login", response_model=UserPublic)
    def login(
        payload: LoginCredentials,
        request: Request,
        response: Response,
        db: Session = Depends(db_dep),
    ) -> UserPublic:
        enforce_rate(request, auth_limiter)
        ident = payload.email.strip().lower()
        user = db.execute(
            select(User).where(
                or_(
                    func.lower(User.email) == ident,
                    func.lower(User.username) == ident,
                )
            )
        ).scalar_one_or_none()
        if not user or not verify_password(payload.password, user.password_hash):
            raise HTTPException(
                status_code=401,
                detail={"code": "invalid_credentials", "message": "Invalid username/email or password."},
            )
        return create_session_response(user, response, db, request.headers.get("user-agent"))

    @router.post("/api/auth/logout")
    def logout(
        response: Response,
        current: tuple[User, UserSession] = Depends(require_csrf),
        db: Session = Depends(db_dep),
    ) -> dict[str, bool]:
        _user, sess = current
        db.delete(sess)
        db.commit()
        clear_session_cookies(
            response,
            secure=settings.cookie_secure,
            samesite=settings.cookie_samesite,
        )
        return {"ok": True}

    @router.post("/api/auth/logout-all")
    def logout_all(
        response: Response,
        current: tuple[User, UserSession] = Depends(require_csrf),
        db: Session = Depends(db_dep),
    ) -> dict[str, Any]:
        """Revokes ALL sessions and removes ALL push subscriptions for the signed-in user."""
        user, _sess = current
        from sqlalchemy import delete as sa_delete

        res_sess = db.execute(sa_delete(UserSession).where(UserSession.user_id == user.id))
        db.execute(sa_delete(PushSubscription).where(PushSubscription.user_id == user.id))
        db.commit()
        clear_session_cookies(
            response,
            secure=settings.cookie_secure,
            samesite=settings.cookie_samesite,
        )
        return {"ok": True, "revokedSessions": res_sess.rowcount or 0}

    @router.get("/api/auth/sessions")
    def list_sessions(
        current: tuple[User, UserSession] = Depends(get_current_session),
        db: Session = Depends(db_dep),
    ) -> dict[str, Any]:
        user, current_sess = current
        now = datetime.now(timezone.utc)
        rows = (
            db.execute(select(UserSession).where(UserSession.user_id == user.id))
            .scalars()
            .all()
        )
        sessions = [
            {
                "id": r.id,
                "deviceLabel": r.device_label or "Unknown device",
                "createdAt": _ensure_utc(r.created_at).isoformat().replace("+00:00", "Z"),
                "lastUsedAt": r.last_used_at or _ensure_utc(r.created_at).isoformat().replace("+00:00", "Z"),
                "expiresAt": _ensure_utc(r.expires_at).isoformat().replace("+00:00", "Z"),
                "isCurrent": r.id == current_sess.id,
            }
            for r in rows
            if _ensure_utc(r.expires_at) > now
        ]
        sessions.sort(key=lambda s: (not s["isCurrent"], s["lastUsedAt"]), reverse=False)
        return {"sessions": sessions}

    @router.delete("/api/auth/sessions/{session_id}")
    def revoke_session(
        session_id: str,
        current: tuple[User, UserSession] = Depends(require_csrf),
        db: Session = Depends(db_dep),
    ) -> dict[str, bool]:
        user, _sess = current
        target = db.execute(
            select(UserSession).where(
                and_(UserSession.id == session_id, UserSession.user_id == user.id)
            )
        ).scalar_one_or_none()
        if not target:
            raise HTTPException(
                status_code=404,
                detail={"code": "not_found", "message": "Session not found."},
            )
        db.delete(target)
        db.commit()
        return {"ok": True}

    @router.get("/api/auth/me", response_model=UserPublic)
    def me(current: tuple[User, UserSession] = Depends(get_current_session)) -> UserPublic:
        user, sess = current
        return UserPublic(
            id=user.id,
            email=user.email,
            username=user.username,
            csrfToken=sess.csrf_token,
            isAdmin=bool(user.is_admin),
        )

    @router.delete("/api/auth/account")
    def delete_account(
        response: Response,
        current: tuple[User, UserSession] = Depends(require_csrf),
        db: Session = Depends(db_dep),
    ) -> dict[str, bool]:
        user, _sess = current
        for model in (
            UserSession,
            SyncedTransaction,
            SyncedCardStatementMeta,
            SyncedPaymentSource,
            SyncedPaymentApp,
            SyncedCategory,
            SyncedRecurringExpense,
            SyncedSavingsGoal,
            SyncedPerson,
            SyncedUserSettings,
        ):
            rows = db.execute(select(model).where(model.user_id == user.id)).scalars().all()
            for r in rows:
                db.delete(r)
        db.delete(user)
        db.commit()
        clear_session_cookies(
            response,
            secure=settings.cookie_secure,
            samesite=settings.cookie_samesite,
        )
        return {"deleted": True}

    @router.get("/api/sync/export")
    def export_user_data(
        current: tuple[User, UserSession] = Depends(get_current_session),
        db: Session = Depends(db_dep),
    ) -> dict:
        user, _sess = current
        bundle = fetch_user_bundle(user.id, since=None, db=db)
        return {
            "app": "KhataFlow",
            "version": 1,
            "exportedAt": _iso_now(),
            "data": {
                **bundle.model_dump(),
                "settings": bundle.settings.model_dump() if bundle.settings else None,
            },
        }

    @router.post("/api/sync", response_model=SyncResponse)
    def sync_incremental(
        payload: SyncRequest,
        request: Request,
        current: tuple[User, UserSession] = Depends(require_csrf),
        db: Session = Depends(db_dep),
    ) -> SyncResponse:
        enforce_rate(request, sync_limiter)
        user, _sess = current
        applied = 0

        # Batch-load existing rows once per table (avoids N+1 queries over remote Postgres)
        sources_by_id = {
            r.id: r
            for r in db.execute(
                select(SyncedPaymentSource).where(SyncedPaymentSource.user_id == user.id)
            ).scalars().all()
        }
        apps_by_id = {
            r.id: r
            for r in db.execute(
                select(SyncedPaymentApp).where(SyncedPaymentApp.user_id == user.id)
            ).scalars().all()
        }
        cats_by_id = {
            r.id: r
            for r in db.execute(
                select(SyncedCategory).where(SyncedCategory.user_id == user.id)
            ).scalars().all()
        }
        txs_by_id = {
            r.id: r
            for r in db.execute(
                select(SyncedTransaction).where(SyncedTransaction.user_id == user.id)
            ).scalars().all()
        }
        metas_by_id = {
            r.id: r
            for r in db.execute(
                select(SyncedCardStatementMeta).where(SyncedCardStatementMeta.user_id == user.id)
            ).scalars().all()
        }
        recurring_by_id = {
            r.id: r
            for r in db.execute(
                select(SyncedRecurringExpense).where(SyncedRecurringExpense.user_id == user.id)
            ).scalars().all()
        }
        goals_by_id = {
            r.id: r
            for r in db.execute(
                select(SyncedSavingsGoal).where(SyncedSavingsGoal.user_id == user.id)
            ).scalars().all()
        }
        people_by_id = {
            r.id: r
            for r in db.execute(
                select(SyncedPerson).where(SyncedPerson.user_id == user.id)
            ).scalars().all()
        }

        for item in payload.changes.paymentSources:
            existing = sources_by_id.get(item.id)
            if existing is None:
                db.add(
                    SyncedPaymentSource(
                        id=item.id,
                        user_id=user.id,
                        name=item.name,
                        type=item.type,
                        statement_day=item.statementDay,
                        due_day=item.dueDay,
                        archived=item.archived,
                        created_at=item.createdAt,
                        updated_at=item.updatedAt,
                        deleted_at=item.deletedAt,
                    )
                )
                applied += 1
            elif item.updatedAt > existing.updated_at:
                existing.name = item.name
                existing.type = item.type
                existing.statement_day = item.statementDay
                existing.due_day = item.dueDay
                existing.archived = item.archived
                existing.updated_at = item.updatedAt
                existing.deleted_at = item.deletedAt
                applied += 1

        for item in payload.changes.paymentApps:
            existing = apps_by_id.get(item.id)
            if existing is None:
                db.add(
                    SyncedPaymentApp(
                        id=item.id,
                        user_id=user.id,
                        name=item.name,
                        archived=item.archived,
                        created_at=item.createdAt,
                        updated_at=item.updatedAt,
                        deleted_at=item.deletedAt,
                    )
                )
                applied += 1
            elif item.updatedAt > existing.updated_at:
                existing.name = item.name
                existing.archived = item.archived
                existing.updated_at = item.updatedAt
                existing.deleted_at = item.deletedAt
                applied += 1

        for item in payload.changes.categories:
            existing = cats_by_id.get(item.id)
            if existing is None:
                db.add(
                    SyncedCategory(
                        id=item.id,
                        user_id=user.id,
                        name=item.name,
                        monthly_limit_paise=item.monthlyLimitPaise,
                        archived=item.archived,
                        created_at=item.createdAt,
                        updated_at=item.updatedAt,
                        deleted_at=item.deletedAt,
                    )
                )
                applied += 1
            elif item.updatedAt > existing.updated_at:
                existing.name = item.name
                existing.monthly_limit_paise = item.monthlyLimitPaise
                existing.archived = item.archived
                existing.updated_at = item.updatedAt
                existing.deleted_at = item.deletedAt
                applied += 1

        for item in payload.changes.transactions:
            existing = txs_by_id.get(item.id)
            if existing is None:
                db.add(
                    SyncedTransaction(
                        id=item.id,
                        user_id=user.id,
                        type=item.type,
                        date=item.date,
                        amount_paise=item.amountPaise,
                        merchant=item.merchant,
                        category_id=item.categoryId,
                        paid_by=item.paidBy,
                        app_id=item.appId,
                        source_id=item.sourceId,
                        split_mode=item.splitMode,
                        shared_paise=item.sharedPaise,
                        friend_share_paise=item.friendSharePaise,
                        statement_override=item.statementOverride,
                        refund_of=item.refundOf,
                        split_with_id=item.splitWithId,
                        note=item.note,
                        created_at=item.createdAt,
                        updated_at=item.updatedAt,
                        deleted_at=item.deletedAt,
                    )
                )
                applied += 1
            elif item.updatedAt > existing.updated_at:
                existing.type = item.type
                existing.date = item.date
                existing.amount_paise = item.amountPaise
                existing.merchant = item.merchant
                existing.category_id = item.categoryId
                existing.paid_by = item.paidBy
                existing.app_id = item.appId
                existing.source_id = item.sourceId
                existing.split_mode = item.splitMode
                existing.shared_paise = item.sharedPaise
                existing.friend_share_paise = item.friendSharePaise
                existing.statement_override = item.statementOverride
                existing.refund_of = item.refundOf
                existing.split_with_id = item.splitWithId
                existing.note = item.note
                existing.updated_at = item.updatedAt
                existing.deleted_at = item.deletedAt
                applied += 1

        for item in payload.changes.cardStatementMeta:
            existing = metas_by_id.get(item.id)
            if existing is None:
                db.add(
                    SyncedCardStatementMeta(
                        id=item.id,
                        user_id=user.id,
                        source_id=item.sourceId,
                        statement_month=item.statementMonth,
                        due_date=item.dueDate,
                        updated_at=item.updatedAt,
                    )
                )
                applied += 1
            elif item.updatedAt > existing.updated_at:
                existing.due_date = item.dueDate
                existing.updated_at = item.updatedAt
                applied += 1

        for item in payload.changes.recurringExpenses:
            existing_r = recurring_by_id.get(item.id)
            if existing_r is None:
                db.add(
                    SyncedRecurringExpense(
                        id=item.id,
                        user_id=user.id,
                        name=item.name,
                        merchant=item.merchant,
                        amount_paise=item.amountPaise,
                        category_id=item.categoryId,
                        paid_by=item.paidBy,
                        app_id=item.appId,
                        source_id=item.sourceId,
                        split_mode=item.splitMode,
                        shared_paise=item.sharedPaise,
                        frequency=item.frequency,
                        day_of_month=item.dayOfMonth,
                        next_due_date=item.nextDueDate,
                        last_logged_date=item.lastLoggedDate,
                        note=item.note,
                        active=item.active,
                        created_at=item.createdAt,
                        updated_at=item.updatedAt,
                        deleted_at=item.deletedAt,
                    )
                )
                applied += 1
            elif item.updatedAt > existing_r.updated_at:
                existing_r.name = item.name
                existing_r.merchant = item.merchant
                existing_r.amount_paise = item.amountPaise
                existing_r.category_id = item.categoryId
                existing_r.paid_by = item.paidBy
                existing_r.app_id = item.appId
                existing_r.source_id = item.sourceId
                existing_r.split_mode = item.splitMode
                existing_r.shared_paise = item.sharedPaise
                existing_r.frequency = item.frequency
                existing_r.day_of_month = item.dayOfMonth
                existing_r.next_due_date = item.nextDueDate
                existing_r.last_logged_date = item.lastLoggedDate
                existing_r.note = item.note
                existing_r.active = item.active
                existing_r.updated_at = item.updatedAt
                existing_r.deleted_at = item.deletedAt
                applied += 1

        for item in payload.changes.savingsGoals:
            existing_g = goals_by_id.get(item.id)
            if existing_g is None:
                db.add(
                    SyncedSavingsGoal(
                        id=item.id,
                        user_id=user.id,
                        name=item.name,
                        target_paise=item.targetPaise,
                        saved_paise=item.savedPaise,
                        target_date=item.targetDate,
                        note=item.note,
                        archived=item.archived,
                        created_at=item.createdAt,
                        updated_at=item.updatedAt,
                        deleted_at=item.deletedAt,
                    )
                )
                applied += 1
            elif item.updatedAt > existing_g.updated_at:
                existing_g.name = item.name
                existing_g.target_paise = item.targetPaise
                existing_g.saved_paise = item.savedPaise
                existing_g.target_date = item.targetDate
                existing_g.note = item.note
                existing_g.archived = item.archived
                existing_g.updated_at = item.updatedAt
                existing_g.deleted_at = item.deletedAt
                applied += 1

        for item in payload.changes.people:
            existing_p = people_by_id.get(item.id)
            if existing_p is None:
                db.add(
                    SyncedPerson(
                        id=item.id,
                        user_id=user.id,
                        name=item.name,
                        email=item.email,
                        upi_id=item.upiId,
                        upi_qr_data=item.upiQrDataUrl,
                        linked_user_id=item.linkedUserId,
                        connection_id=item.connectionId,
                        note=item.note,
                        archived=item.archived,
                        created_at=item.createdAt,
                        updated_at=item.updatedAt,
                        deleted_at=item.deletedAt,
                    )
                )
                applied += 1
            elif item.updatedAt > existing_p.updated_at:
                existing_p.name = item.name
                existing_p.email = item.email
                existing_p.upi_id = item.upiId
                existing_p.upi_qr_data = item.upiQrDataUrl
                existing_p.linked_user_id = item.linkedUserId
                existing_p.connection_id = item.connectionId
                existing_p.note = item.note
                existing_p.archived = item.archived
                existing_p.updated_at = item.updatedAt
                existing_p.deleted_at = item.deletedAt
                applied += 1

        if payload.changes.settings:
            s_in = payload.changes.settings
            existing_s = db.execute(
                select(SyncedUserSettings).where(SyncedUserSettings.user_id == user.id)
            ).scalar_one_or_none()
            if existing_s is None:
                db.add(
                    SyncedUserSettings(
                        user_id=user.id,
                        monthly_budget_paise=s_in.monthlyBudgetPaise,
                        flatmate_name=s_in.flatmateName,
                        theme=s_in.theme,
                        last_backup_at=s_in.lastBackupAt,
                        updated_at=s_in.updatedAt,
                    )
                )
                user.upi_id = s_in.upiId
                user.upi_qr_data = s_in.upiQrDataUrl
                if s_in.scheduledReminders is not None:
                    user.reminder_prefs_json = json.dumps(s_in.scheduledReminders.model_dump())
                applied += 1
            elif s_in.updatedAt > existing_s.updated_at:
                existing_s.monthly_budget_paise = s_in.monthlyBudgetPaise
                existing_s.flatmate_name = s_in.flatmateName
                existing_s.theme = s_in.theme
                existing_s.last_backup_at = s_in.lastBackupAt
                existing_s.updated_at = s_in.updatedAt
                user.upi_id = s_in.upiId
                user.upi_qr_data = s_in.upiQrDataUrl
                if s_in.scheduledReminders is not None:
                    user.reminder_prefs_json = json.dumps(s_in.scheduledReminders.model_dump())
                applied += 1

        db.commit()

        server_changes = fetch_user_bundle(user.id, since=payload.since, db=db)
        return SyncResponse(serverTime=_iso_now(), appliedCount=applied, changes=server_changes)

    return router
