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

import json
import logging
import uuid
from datetime import datetime, timezone
from typing import Any, Callable, Optional

from fastapi import APIRouter, Cookie, Depends, Header, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import and_, delete, select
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
from .models import PushSubscription, User, UserSession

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

    return router
