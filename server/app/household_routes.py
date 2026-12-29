"""Multi-member 2-way Splitwise-style Shared Ledger routes.

Privacy & trust guarantees:
- Each user has their own separate login & private ledger.
- A user can connect with one OR multiple members (flatmates, friends, family) via invite code/email.
- ONLY shared expenses, shared refunds, and settlements for a SPECIFIC connection are shared with
  that specific partner (so a split with Ashu is NEVER visible to Priya).
- Private expenses, cards, UPI apps, bank accounts, budgets, and goals are NEVER exposed.
- Only the creator (created_by_user_id) can edit or soft-delete a shared entry.
"""

from __future__ import annotations

import secrets
import uuid
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Cookie, Depends, Header, HTTPException, Query
from sqlalchemy import and_, or_, select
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
from .models import HouseholdConnection, SharedEntry, User, UserSession
from .push_routes import send_push_to_user
from .sync_schemas import (
    HouseholdAcceptRequest,
    HouseholdConnectionPublic,
    HouseholdInviteRequest,
    HouseholdStatusResponse,
    SharedEntryPublic,
    SharedSyncRequest,
    SharedSyncResponse,
)


def _iso_now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _generate_invite_code() -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    p1 = "".join(secrets.choice(alphabet) for _ in range(3))
    p2 = "".join(secrets.choice(alphabet) for _ in range(4))
    return f"{p1}-{p2}"


def _format_rupees(paise: int) -> str:
    rupees = paise / 100
    return f"₹{int(rupees):,}" if paise % 100 == 0 else f"₹{rupees:,.2f}"


def _display_name(email: str, username: Optional[str] = None) -> str:
    if username and username.strip():
        return username.strip()
    local = email.split("@")[0].replace(".", " ").replace("_", " ").replace("-", " ").strip()
    return local.title() if local else "Your friend"


def build_household_router(
    session_factory,
    settings: Optional[ServerSettings] = None,
) -> APIRouter:
    router = APIRouter()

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

    def get_active_connections(user_id: str, db: Session) -> list[HouseholdConnection]:
        return list(
            db.execute(
                select(HouseholdConnection).where(
                    and_(
                        HouseholdConnection.status == "accepted",
                        or_(
                            HouseholdConnection.user_a_id == user_id,
                            HouseholdConnection.user_b_id == user_id,
                        ),
                    )
                )
            )
            .scalars()
            .all()
        )

    def to_public(conn: HouseholdConnection, current_user_id: str, db: Session) -> HouseholdConnectionPublic:
        is_initiator = conn.user_a_id == current_user_id
        partner_id = conn.user_b_id if is_initiator else conn.user_a_id
        partner_email: Optional[str] = None
        partner_username: Optional[str] = None
        partner_upi_id: Optional[str] = None
        partner_upi_qr_data: Optional[str] = None
        if partner_id:
            partner = db.execute(select(User).where(User.id == partner_id)).scalar_one_or_none()
            partner_email = partner.email if partner else None
            partner_username = partner.username if partner else None
            # Privacy: ONLY share receiving UPI ID & QR with actively accepted connections
            if conn.status == "accepted" and partner:
                partner_upi_id = partner.upi_id
                partner_upi_qr_data = partner.upi_qr_data
        return HouseholdConnectionPublic(
            id=conn.id,
            status=conn.status,
            inviteCode=conn.invite_code,
            inviteEmail=conn.invite_email,
            partnerEmail=partner_email,
            partnerUsername=partner_username,
            partnerUserId=partner_id,
            partnerUpiId=partner_upi_id,
            partnerUpiQrData=partner_upi_qr_data,
            isInitiator=is_initiator,
            createdAt=conn.created_at,
            updatedAt=conn.updated_at,
        )

    @router.get("/api/household", response_model=HouseholdStatusResponse)
    def get_household_status(
        current: tuple[User, UserSession] = Depends(get_current_session),
        db: Session = Depends(db_dep),
    ) -> HouseholdStatusResponse:
        user, _sess = current
        active_conns = get_active_connections(user.id, db)
        pub_conns = [to_public(c, user.id, db) for c in active_conns]

        incoming = db.execute(
            select(HouseholdConnection).where(
                and_(
                    HouseholdConnection.status == "pending",
                    HouseholdConnection.user_a_id != user.id,
                    HouseholdConnection.invite_email == user.email,
                )
            )
        ).scalars().all()

        outgoing = db.execute(
            select(HouseholdConnection).where(
                and_(
                    HouseholdConnection.status == "pending",
                    HouseholdConnection.user_a_id == user.id,
                )
            )
        ).scalars().all()

        return HouseholdStatusResponse(
            active=pub_conns[0] if pub_conns else None,
            connections=pub_conns,
            pendingIncoming=[to_public(c, user.id, db) for c in incoming],
            pendingOutgoing=[to_public(c, user.id, db) for c in outgoing],
        )

    @router.post("/api/household/invite", response_model=HouseholdConnectionPublic, status_code=201)
    def create_invite(
        payload: HouseholdInviteRequest,
        current: tuple[User, UserSession] = Depends(require_csrf),
        db: Session = Depends(db_dep),
    ) -> HouseholdConnectionPublic:
        user, _sess = current
        if payload.partnerEmail and payload.partnerEmail == user.email:
            raise HTTPException(
                status_code=400,
                detail={"code": "self_invite", "message": "You cannot invite your own email address."},
            )

        # Prevent duplicate active link with the same person
        if payload.partnerEmail:
            target = db.execute(select(User).where(User.email == payload.partnerEmail)).scalar_one_or_none()
            if target:
                already = db.execute(
                    select(HouseholdConnection).where(
                        and_(
                            HouseholdConnection.status == "accepted",
                            or_(
                                and_(
                                    HouseholdConnection.user_a_id == user.id,
                                    HouseholdConnection.user_b_id == target.id,
                                ),
                                and_(
                                    HouseholdConnection.user_a_id == target.id,
                                    HouseholdConnection.user_b_id == user.id,
                                ),
                            ),
                        )
                    )
                ).scalar_one_or_none()
                if already:
                    raise HTTPException(
                        status_code=409,
                        detail={"code": "already_connected", "message": f"You are already connected with {payload.partnerEmail}."},
                    )

        code = _generate_invite_code()
        while db.execute(
            select(HouseholdConnection).where(HouseholdConnection.invite_code == code)
        ).scalar_one_or_none():
            code = _generate_invite_code()

        now = _iso_now()
        conn = HouseholdConnection(
            id=str(uuid.uuid4()),
            user_a_id=user.id,
            user_b_id=None,
            invite_email=payload.partnerEmail,
            invite_code=code,
            status="pending",
            created_at=now,
            updated_at=now,
        )
        db.add(conn)
        db.commit()
        if settings and payload.partnerEmail:
            target_user = db.execute(select(User).where(User.email == payload.partnerEmail)).scalar_one_or_none()
            if target_user and target_user.id != user.id:
                send_push_to_user(
                    session_factory=session_factory,
                    settings=settings,
                    user_id=target_user.id,
                    title="New KhataFlow invite",
                    body=f"{_display_name(user.email, user.username)} invited you to share split expenses.",
                    url="./#/people",
                    tag=f"invite-{conn.id}",
                )
        return to_public(conn, user.id, db)

    @router.post("/api/household/accept", response_model=HouseholdConnectionPublic)
    def accept_invite(
        payload: HouseholdAcceptRequest,
        current: tuple[User, UserSession] = Depends(require_csrf),
        db: Session = Depends(db_dep),
    ) -> HouseholdConnectionPublic:
        user, _sess = current

        conn: Optional[HouseholdConnection] = None
        if payload.inviteCode:
            normalized = payload.inviteCode.strip().upper()
            conn = db.execute(
                select(HouseholdConnection).where(
                    and_(
                        HouseholdConnection.invite_code == normalized,
                        HouseholdConnection.status == "pending",
                    )
                )
            ).scalar_one_or_none()
        elif payload.connectionId:
            conn = db.execute(
                select(HouseholdConnection).where(
                    and_(
                        HouseholdConnection.id == payload.connectionId.strip(),
                        HouseholdConnection.status == "pending",
                        HouseholdConnection.invite_email == user.email,
                    )
                )
            ).scalar_one_or_none()
        else:
            raise HTTPException(
                status_code=400,
                detail={"code": "missing_invite", "message": "Provide an invite code or select a pending invite."},
            )

        if not conn:
            raise HTTPException(
                status_code=404,
                detail={"code": "invite_not_found", "message": "Invite not found or already used."},
            )
        if conn.user_a_id == user.id:
            raise HTTPException(
                status_code=400,
                detail={"code": "self_accept", "message": "You cannot accept your own invite code."},
            )
        if conn.invite_email and conn.invite_email != user.email:
            raise HTTPException(
                status_code=403,
                detail={"code": "wrong_account", "message": "This invite was sent to a different email address."},
            )

        # Prevent duplicate link between the same pair
        duplicate = db.execute(
            select(HouseholdConnection).where(
                and_(
                    HouseholdConnection.status == "accepted",
                    or_(
                        and_(
                            HouseholdConnection.user_a_id == conn.user_a_id,
                            HouseholdConnection.user_b_id == user.id,
                        ),
                        and_(
                            HouseholdConnection.user_a_id == user.id,
                            HouseholdConnection.user_b_id == conn.user_a_id,
                        ),
                    ),
                )
            )
        ).scalar_one_or_none()
        if duplicate:
            conn.status = "removed"
            conn.updated_at = _iso_now()
            db.commit()
            return to_public(duplicate, user.id, db)

        conn.user_b_id = user.id
        conn.status = "accepted"
        conn.updated_at = _iso_now()
        db.commit()
        return to_public(conn, user.id, db)

    @router.delete("/api/household")
    def disconnect_household(
        connection_id: Optional[str] = Query(default=None, alias="connectionId"),
        current: tuple[User, UserSession] = Depends(require_csrf),
        db: Session = Depends(db_dep),
    ) -> dict[str, bool]:
        user, _sess = current
        now = _iso_now()

        if connection_id:
            conn = db.execute(
                select(HouseholdConnection).where(
                    and_(
                        HouseholdConnection.id == connection_id,
                        or_(
                            HouseholdConnection.user_a_id == user.id,
                            HouseholdConnection.user_b_id == user.id,
                        ),
                    )
                )
            ).scalar_one_or_none()
            if conn:
                conn.status = "removed"
                conn.updated_at = now
                db.commit()
            return {"disconnected": True}

        active_conns = get_active_connections(user.id, db)
        for c in active_conns:
            c.status = "removed"
            c.updated_at = now
        pending = db.execute(
            select(HouseholdConnection).where(
                and_(
                    HouseholdConnection.status == "pending",
                    HouseholdConnection.user_a_id == user.id,
                )
            )
        ).scalars().all()
        for p in pending:
            p.status = "removed"
            p.updated_at = now
        db.commit()
        return {"disconnected": True}

    @router.post("/api/household/sync", response_model=SharedSyncResponse)
    def sync_shared_entries(
        payload: SharedSyncRequest,
        current: tuple[User, UserSession] = Depends(require_csrf),
        db: Session = Depends(db_dep),
    ) -> SharedSyncResponse:
        user, _sess = current
        active_conns = get_active_connections(user.id, db)
        if not active_conns:
            return SharedSyncResponse(serverTime=_iso_now(), appliedCount=0, rejectedIds=[], entries=[])

        conn_by_id = {c.id: c for c in active_conns if c.user_b_id}
        partner_info_by_conn: dict[str, tuple[str, Optional[str], Optional[str]]] = {}
        for c in active_conns:
            if not c.user_b_id:
                continue
            partner_id = c.user_b_id if c.user_a_id == user.id else c.user_a_id
            partner_row = db.execute(select(User).where(User.id == partner_id)).scalar_one_or_none()
            partner_info_by_conn[c.id] = (
                partner_id,
                partner_row.email if partner_row else None,
                partner_row.username if partner_row else None,
            )

        default_conn = active_conns[0] if len(active_conns) == 1 else None
        server_now = _iso_now()
        applied = 0
        rejected_ids: list[str] = []
        push_events: list[tuple[str, str, str, str]] = []

        for item in payload.entries:
            target_conn = conn_by_id.get(item.connectionId or "") if item.connectionId else default_conn
            if not target_conn or not target_conn.user_b_id:
                rejected_ids.append(item.id)
                continue

            allowed_payers = {target_conn.user_a_id, target_conn.user_b_id}
            if item.paidByUserId not in allowed_payers:
                rejected_ids.append(item.id)
                continue

            partner_id = target_conn.user_b_id if target_conn.user_a_id == user.id else target_conn.user_a_id
            existing = db.execute(
                select(SharedEntry).where(SharedEntry.id == item.id)
            ).scalar_one_or_none()

            if existing is None:
                db.add(
                    SharedEntry(
                        id=item.id,
                        connection_id=target_conn.id,
                        created_by_user_id=user.id,
                        paid_by_user_id=item.paidByUserId,
                        type=item.type,
                        date=item.date,
                        amount_paise=item.amountPaise,
                        merchant=item.merchant,
                        category_name=item.categoryName,
                        split_mode=item.splitMode,
                        shared_paise=item.sharedPaise,
                        note=item.note,
                        created_at=item.createdAt,
                        # Always stamp server UTC time so clock skew between phones NEVER hides entries
                        updated_at=server_now,
                        deleted_at=item.deletedAt,
                    )
                )
                applied += 1
                if not item.deletedAt:
                    sender_name = _display_name(user.email, user.username)
                    if item.type == "settlement":
                        push_events.append((
                            partner_id,
                            f"{sender_name} recorded a settlement",
                            f"{_format_rupees(item.amountPaise)} settlement recorded.",
                            f"split-{item.id}",
                        ))
                    else:
                        push_events.append((
                            partner_id,
                            f"{sender_name} added a split with you",
                            f"{item.merchant or 'Shared expense'} · {_format_rupees(item.amountPaise)}",
                            f"split-{item.id}",
                        ))
            else:
                if existing.connection_id != target_conn.id or existing.created_by_user_id != user.id:
                    rejected_ids.append(item.id)
                    continue
                # Only update when content actually changed (prevents duplicate notifications on idempotent resyncs)
                content_changed = (
                    existing.type != item.type
                    or existing.date != item.date
                    or existing.amount_paise != item.amountPaise
                    or existing.merchant != item.merchant
                    or existing.category_name != item.categoryName
                    or existing.paid_by_user_id != item.paidByUserId
                    or existing.split_mode != item.splitMode
                    or existing.shared_paise != item.sharedPaise
                    or existing.note != item.note
                    or existing.deleted_at != item.deletedAt
                )
                if content_changed:
                    existing.type = item.type
                    existing.date = item.date
                    existing.amount_paise = item.amountPaise
                    existing.merchant = item.merchant
                    existing.category_name = item.categoryName
                    existing.paid_by_user_id = item.paidByUserId
                    existing.split_mode = item.splitMode
                    existing.shared_paise = item.sharedPaise
                    existing.note = item.note
                    existing.updated_at = server_now
                    existing.deleted_at = item.deletedAt
                    applied += 1
                    if not item.deletedAt:
                        sender_name = _display_name(user.email, user.username)
                        push_events.append((
                            partner_id,
                            f"{sender_name} updated a split",
                            f"{item.merchant or 'Shared expense'} · {_format_rupees(item.amountPaise)}",
                            f"split-{item.id}",
                        ))

        db.commit()

        # Dispatch real lock-screen Web Push alerts to partner's subscribed devices (best-effort)
        if settings and push_events:
            for target_uid, title, body, tag in push_events:
                send_push_to_user(
                    session_factory=session_factory,
                    settings=settings,
                    user_id=target_uid,
                    title=title,
                    body=body,
                    url="./#/history",
                    tag=tag,
                )

        conn_ids = list(conn_by_id.keys())
        query = select(SharedEntry).where(SharedEntry.connection_id.in_(conn_ids))
        if payload.since:
            query = select(SharedEntry).where(
                and_(
                    SharedEntry.connection_id.in_(conn_ids),
                    SharedEntry.updated_at > payload.since,
                )
            )
        rows = db.execute(query).scalars().all()

        return SharedSyncResponse(
            serverTime=_iso_now(),
            appliedCount=applied,
            rejectedIds=rejected_ids,
            entries=[
                SharedEntryPublic(
                    id=r.id,
                    connectionId=r.connection_id,
                    type=r.type,  # type: ignore[arg-type]
                    date=r.date,
                    amountPaise=r.amount_paise,
                    merchant=r.merchant,
                    categoryName=r.category_name,
                    paidByUserId=r.paid_by_user_id,
                    splitMode=r.split_mode,  # type: ignore[arg-type]
                    sharedPaise=r.shared_paise,
                    note=r.note,
                    createdAt=r.created_at,
                    updatedAt=r.updated_at,
                    deletedAt=r.deleted_at,
                    createdByUserId=r.created_by_user_id,
                    partnerUserId=partner_info_by_conn[r.connection_id][0],
                    partnerEmail=partner_info_by_conn[r.connection_id][1],
                    partnerUsername=partner_info_by_conn[r.connection_id][2],
                    isMine=r.created_by_user_id == user.id,
                    paidByMe=r.paid_by_user_id == user.id,
                )
                for r in rows
            ],
        )

    return router
