"""Argon2id password hashing, opaque HttpOnly session tokens, and CSRF helpers."""

from __future__ import annotations

import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError
from fastapi import Response

SESSION_COOKIE_NAME = "kf_session"
CSRF_COOKIE_NAME = "kf_csrf"
CSRF_HEADER_NAME = "X-CSRF-Token"

_hasher = PasswordHasher(time_cost=2, memory_cost=32768, parallelism=2)


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return _hasher.verify(password_hash, password)
    except (VerifyMismatchError, InvalidHashError):
        return False


def generate_session_token() -> str:
    return secrets.token_urlsafe(32)


def generate_csrf_token() -> str:
    return secrets.token_urlsafe(24)


def hash_session_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def extract_session_token(cookie_token: str | None, authorization: str | None) -> str | None:
    """Accepts either Authorization: Bearer <token> (for cross-domain browsers blocking 3P cookies)
    or the HttpOnly kf_session cookie."""
    if authorization and authorization.lower().startswith("bearer "):
        tok = authorization[7:].strip()
        if tok:
            return tok
    return cookie_token or None


def verify_csrf(header_token: str | None, expected_token: str) -> bool:
    if not header_token or not expected_token:
        return False
    return hmac.compare_digest(header_token.encode("utf-8"), expected_token.encode("utf-8"))


def session_expiry(days: int = 30) -> datetime:
    return datetime.now(timezone.utc) + timedelta(days=days)


def set_session_cookies(
    response: Response,
    raw_session_token: str,
    csrf_token: str,
    secure: bool,
    max_age_days: int = 30,
    samesite: str = "lax",
) -> None:
    max_age = max_age_days * 24 * 60 * 60
    mode = samesite if samesite in {"lax", "strict", "none"} else "lax"
    # Browsers require Secure=True when SameSite=None
    is_secure = True if mode == "none" else secure
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=raw_session_token,
        httponly=True,
        secure=is_secure,
        samesite=mode,
        max_age=max_age,
        path="/",
    )
    # Readable by the frontend JS so it can send X-CSRF-Token (double-submit pattern)
    response.set_cookie(
        key=CSRF_COOKIE_NAME,
        value=csrf_token,
        httponly=False,
        secure=is_secure,
        samesite=mode,
        max_age=max_age,
        path="/",
    )


def clear_session_cookies(response: Response, secure: bool, samesite: str = "lax") -> None:
    mode = samesite if samesite in {"lax", "strict", "none"} else "lax"
    is_secure = True if mode == "none" else secure
    response.delete_cookie(key=SESSION_COOKIE_NAME, httponly=True, secure=is_secure, samesite=mode, path="/")
    response.delete_cookie(key=CSRF_COOKIE_NAME, httponly=False, secure=is_secure, samesite=mode, path="/")
