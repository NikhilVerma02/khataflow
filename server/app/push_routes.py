"""W3C Web Push (VAPID) subscription routes & RFC 8291 encrypted sender.

Security & privacy guarantees:
- VAPID private key stays strictly in server env vars (never exposed to browser).
- Payloads are encrypted end-to-end by pywebpush (RFC 8291); Google FCM / Apple APNs
  only relay ciphertext and cannot read notification contents.
- Subscriptions are strictly scoped to authenticated `user_id` (`ON DELETE CASCADE`).
- Dead/unsubscribed endpoints (HTTP 404/410) are pruned automatically.
- Never crashes or blocks split saves if VAPID keys are not configured yet.
"""

from __future__ import annotations

import calendar
import hmac
import json
import logging
import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Any, Callable, Optional

from fastapi import APIRouter, Cookie, Depends, Header, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import and_, delete, or_, select
from sqlalchemy.orm import Session

from .auth import (
    CSRF_HEADER_NAME,
    SESSION_COOKIE_NAME,
    extract_session_token,
    hash_session_token,
    verify_csrf,
)
from .config import ServerSettings
from .database import get_db_session
from .models import (
    HouseholdConnection,
    PushSubscription,
    SyncedPaymentSource,
    SyncedRecurringExpense,
    User,
    UserSession,
)

logger = logging.getLogger("khataflow.push")


def _iso_now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


class PushKeysPayload(BaseModel):
    p256dh: str = Field(..., min_length=10, max_length=255)
    auth: str = Field(..., min_length=6, max_length=255)


class PushSubscribePayload(BaseModel):
    endpoint: str = Field(..., min_length=12, max_length=2000)
    keys: PushKeysPayload


class PushUnsubscribePayload(BaseModel):
    endpoint: str = Field(..., min_length=12, max_length=2000)


class ScheduledPushRequest(BaseModel):
    """Optional date override (YYYY-MM-DD, IST) for deterministic tests."""

    today: Optional[str] = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")


def _today_ist() -> date:
    ist = timezone(timedelta(hours=5, minutes=30))
    return datetime.now(ist).date()


def _next_due_date_for_day(today: date, due_day: int) -> date:
    """Returns the next occurrence (>= today) of a card's monthly due day (clamped for short months)."""
    last_this_month = calendar.monthrange(today.year, today.month)[1]
    candidate = date(today.year, today.month, min(max(1, due_day), last_this_month))
    if candidate >= today:
        return candidate
    if today.month == 12:
        ny, nm = today.year + 1, 1
    else:
        ny, nm = today.year, today.month + 1
    last_next = calendar.monthrange(ny, nm)[1]
    return date(ny, nm, min(max(1, due_day), last_next))


def _format_rupees(paise: int) -> str:
    rupees = paise / 100
    return f"₹{int(rupees):,}" if paise % 100 == 0 else f"₹{rupees:,.2f}"


def _parse_reminder_prefs(raw: Optional[str]) -> dict[str, bool]:
    defaults = {
        "cardDueEnabled": True,
        "recurringDueEnabled": True,
        "fridaySettleEnabled": False,
    }
    if not raw:
        return defaults
    try:
        parsed = json.loads(raw)
        if not isinstance(parsed, dict):
            return defaults
        return {
            "cardDueEnabled": bool(parsed.get("cardDueEnabled", True)),
            "recurringDueEnabled": bool(parsed.get("recurringDueEnabled", True)),
            "fridaySettleEnabled": bool(parsed.get("fridaySettleEnabled", False)),
        }
    except Exception:
        return defaults


def _default_webpush_sender(
    subscription_info: dict[str, Any],
    data: str,
    vapid_private_key: str,
    vapid_claims: dict[str, str],
) -> None:
    from pywebpush import webpush

    webpush(
        subscription_info=subscription_info,
        data=data,
        vapid_private_key=vapid_private_key,
        vapid_claims=vapid_claims,
        ttl=86400,
    )


def send_push_to_user(
    session_factory,
    settings: ServerSettings,
    user_id: str,
    title: str,
    body: str,
    url: str = "./#/history",
    tag: str = "khataflow-split",
    sender: Optional[Callable[..., None]] = None,
) -> int:
    """Sends an encrypted Web Push alert to all active devices subscribed by `user_id`.
    Returns count of successfully dispatched notifications (0 when VAPID is unset).
    """
    if not settings.vapid_public_key or not settings.vapid_private_key:
        return 0

    dispatch = sender or _default_webpush_sender
    payload = json.dumps({"title": title[:80], "body": body[:200], "url": url, "tag": tag})
    sent = 0
    dead_ids: list[str] = []

    with session_factory() as db:
        subs = (
            db.execute(select(PushSubscription).where(PushSubscription.user_id == user_id))
            .scalars()
            .all()
        )
        if not subs:
            return 0

        for sub in subs:
            sub_info = {
                "endpoint": sub.endpoint,
                "keys": {"p256dh": sub.p256dh, "auth": sub.auth},
            }
            try:
                dispatch(
                    subscription_info=sub_info,
                    data=payload,
                    vapid_private_key=settings.vapid_private_key,
                    vapid_claims={"sub": settings.vapid_subject or "mailto:admin@khataflow.local"},
                )
                sent += 1
            except ImportError:
                logger.warning("pywebpush_missing")
                return 0
            except Exception as exc:
                status = getattr(getattr(exc, "response", None), "status_code", None)
                if status in (404, 410):
                    dead_ids.append(sub.id)
                else:
                    logger.warning("webpush_failed status=%s", status)

        if dead_ids:
            db.execute(delete(PushSubscription).where(PushSubscription.id.in_(dead_ids)))
            db.commit()

    return sent


def build_push_router(
    settings: ServerSettings,
    session_factory,
    sender: Optional[Callable[..., None]] = None,
) -> APIRouter:
    router = APIRouter(prefix="/api/push", tags=["push"])

    def db_dep():
        yield from get_db_session(session_factory)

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
        sess = db.execute(
            select(UserSession).where(UserSession.token_hash == hash_session_token(raw_token))
        ).scalar_one_or_none()
        if not sess or _ensure_utc(sess.expires_at) <= datetime.now(timezone.utc):
            raise HTTPException(
                status_code=401,
                detail={"code": "session_expired", "message": "Session expired. Please sign in again."},
            )
        user = db.execute(select(User).where(User.id == sess.user_id)).scalar_one_or_none()
        if not user:
            raise HTTPException(
                status_code=401,
                detail={"code": "unauthenticated", "message": "Please sign in."},
            )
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

    @router.get("/public-key")
    def get_public_key() -> dict[str, Any]:
        configured = bool(settings.vapid_public_key and settings.vapid_private_key)
        return {
            "configured": configured,
            "publicKey": settings.vapid_public_key if configured else "",
        }

    @router.post("/subscribe")
    def subscribe(
        payload: PushSubscribePayload,
        user_agent: Optional[str] = Header(default="", alias="User-Agent"),
        current: tuple[User, UserSession] = Depends(require_csrf),
        db: Session = Depends(db_dep),
    ) -> dict[str, bool]:
        user, _sess = current
        now = _iso_now()
        existing = db.execute(
            select(PushSubscription).where(PushSubscription.endpoint == payload.endpoint)
        ).scalar_one_or_none()
        if existing:
            # Rebind to the currently authenticated user (important on shared devices)
            existing.user_id = user.id
            existing.p256dh = payload.keys.p256dh
            existing.auth = payload.keys.auth
            existing.user_agent = (user_agent or "")[:255]
            existing.updated_at = now
        else:
            db.add(
                PushSubscription(
                    id=str(uuid.uuid4()),
                    user_id=user.id,
                    endpoint=payload.endpoint,
                    p256dh=payload.keys.p256dh,
                    auth=payload.keys.auth,
                    user_agent=(user_agent or "")[:255],
                    created_at=now,
                    updated_at=now,
                )
            )
        db.commit()
        return {"ok": True}

    @router.delete("/unsubscribe")
    def unsubscribe(
        payload: PushUnsubscribePayload,
        current: tuple[User, UserSession] = Depends(require_csrf),
        db: Session = Depends(db_dep),
    ) -> dict[str, bool]:
        user, _sess = current
        db.execute(
            delete(PushSubscription).where(
                and_(
                    PushSubscription.user_id == user.id,
                    PushSubscription.endpoint == payload.endpoint,
                )
            )
        )
        db.commit()
        return {"ok": True}

    @router.post("/test")
    def send_test_push(
        current: tuple[User, UserSession] = Depends(require_csrf),
    ) -> dict[str, Any]:
        user, _sess = current
        if not settings.vapid_public_key or not settings.vapid_private_key:
            return {"sent": 0, "configured": False}
        sent = send_push_to_user(
            session_factory=session_factory,
            settings=settings,
            user_id=user.id,
            title="KhataFlow lock-screen push",
            body="Push notifications are active! You’ll get alerts even when the app is closed.",
            url="./#/",
            tag="khataflow-push-test",
            sender=sender,
        )
        return {"sent": sent, "configured": True}

    @router.post("/run-scheduled")
    def run_scheduled_pushes(
        payload: Optional[ScheduledPushRequest] = None,
        x_cron_secret: Optional[str] = Header(default=None, alias="X-Cron-Secret"),
        db: Session = Depends(db_dep),
    ) -> dict[str, Any]:
        """Daily cron endpoint (invoked by GitHub Actions at 09:00 IST).

        - Strictly authenticated via X-Cron-Secret (`hmac.compare_digest`).
        - Strictly idempotent per user per local date (`last_scheduled_push_date`).
        - Sends credit card due alerts (3d/0d), recurring bills (1d/0d), and optional Friday settle nudge.
        """
        if not settings.cron_secret:
            raise HTTPException(
                status_code=503,
                detail={"code": "cron_unconfigured", "message": "CRON_SECRET is not configured."},
            )
        if not x_cron_secret or not hmac.compare_digest(
            x_cron_secret.encode("utf-8"), settings.cron_secret.encode("utf-8")
        ):
            raise HTTPException(
                status_code=401,
                detail={"code": "unauthorized", "message": "Invalid cron secret."},
            )

        today = (
            date.fromisoformat(payload.today)
            if payload and payload.today
            else _today_ist()
        )
        today_str = today.isoformat()
        tomorrow_str = (today + timedelta(days=1)).isoformat()

        subscribed_user_ids = list(
            db.execute(select(PushSubscription.user_id).distinct()).scalars().all()
        )
        users_checked = 0
        notifications_sent = 0
        skipped_already_sent = 0

        for uid in subscribed_user_ids:
            user = db.execute(select(User).where(User.id == uid)).scalar_one_or_none()
            if not user:
                continue
            users_checked += 1
            if user.last_scheduled_push_date == today_str:
                skipped_already_sent += 1
                continue

            prefs = _parse_reminder_prefs(user.reminder_prefs_json)
            alerts: list[tuple[str, str, str, str]] = []

            if prefs["cardDueEnabled"]:
                cards = (
                    db.execute(
                        select(SyncedPaymentSource).where(
                            and_(
                                SyncedPaymentSource.user_id == user.id,
                                SyncedPaymentSource.type == "credit_card",
                                SyncedPaymentSource.archived.is_(False),
                                SyncedPaymentSource.deleted_at.is_(None),
                            )
                        )
                    )
                    .scalars()
                    .all()
                )
                for card in cards:
                    if not card.due_day:
                        continue
                    due = _next_due_date_for_day(today, card.due_day)
                    days_left = (due - today).days
                    if days_left == 0:
                        alerts.append(
                            (
                                f"{card.name} bill due today",
                                "Open KhataFlow to check your statement total before paying.",
                                "./#/summary",
                                f"card-due-{card.id}-{today_str}",
                            )
                        )
                    elif days_left == 3:
                        alerts.append(
                            (
                                f"{card.name} bill due in 3 days",
                                f"Due on {due.strftime('%d %b %Y')}. Check your card summary.",
                                "./#/summary",
                                f"card-due3-{card.id}-{today_str}",
                            )
                        )

            if prefs["recurringDueEnabled"]:
                rules = (
                    db.execute(
                        select(SyncedRecurringExpense).where(
                            and_(
                                SyncedRecurringExpense.user_id == user.id,
                                SyncedRecurringExpense.active.is_(True),
                                SyncedRecurringExpense.deleted_at.is_(None),
                            )
                        )
                    )
                    .scalars()
                    .all()
                )
                for rule in rules:
                    if rule.next_due_date == today_str:
                        alerts.append(
                            (
                                f"{rule.name} due today",
                                f"{_format_rupees(rule.amount_paise)} at {rule.merchant}. Tap to log it.",
                                "./#/settings",
                                f"rec-due-{rule.id}-{today_str}",
                            )
                        )
                    elif rule.next_due_date == tomorrow_str:
                        alerts.append(
                            (
                                f"{rule.name} due tomorrow",
                                f"{_format_rupees(rule.amount_paise)} at {rule.merchant}.",
                                "./#/settings",
                                f"rec-due1-{rule.id}-{today_str}",
                            )
                        )

            if prefs["fridaySettleEnabled"] and today.weekday() == 4:
                has_conn = (
                    db.execute(
                        select(HouseholdConnection.id).where(
                            and_(
                                HouseholdConnection.status == "accepted",
                                or_(
                                    HouseholdConnection.user_a_id == user.id,
                                    HouseholdConnection.user_b_id == user.id,
                                ),
                            )
                        )
                    ).first()
                    is not None
                )
                if has_conn:
                    alerts.append(
                        (
                            "Friday settle-up reminder",
                            "Quick check — see if you or your friends have splits to settle this weekend.",
                            "./#/people",
                            f"friday-settle-{today_str}",
                        )
                    )

            for title, body, url, tag in alerts:
                notifications_sent += send_push_to_user(
                    session_factory=session_factory,
                    settings=settings,
                    user_id=user.id,
                    title=title,
                    body=body,
                    url=url,
                    tag=tag,
                    sender=sender,
                )

            user.last_scheduled_push_date = today_str
            db.commit()

        return {
            "ok": True,
            "date": today_str,
            "usersChecked": users_checked,
            "skippedAlreadySent": skipped_already_sent,
            "notificationsSent": notifications_sent,
        }

    return router
