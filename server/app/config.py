"""Environment-driven configuration for the KhataFlow API server (Phase 5 & 6)."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

# Always load server/.env regardless of the working directory
load_dotenv(Path(__file__).resolve().parents[1] / ".env")
load_dotenv()


def _parse_bool(raw: str, default: bool) -> bool:
    if not raw:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


@dataclass(frozen=True)
class ServerSettings:
    gemini_api_key: str
    gemini_model: str
    api_access_token: str
    allowed_origins: tuple[str, ...]
    rate_limit_rpm: int
    auth_rate_limit_rpm: int
    request_timeout_seconds: float
    max_retries: int
    database_url: str
    cookie_secure: bool
    session_days: int
    cookie_samesite: str = "lax"
    admin_username: str = ""
    admin_password: str = ""
    vapid_public_key: str = ""
    vapid_private_key: str = ""
    vapid_subject: str = "mailto:admin@khataflow.local"
    cron_secret: str = ""


def load_settings() -> ServerSettings:
    origins_raw = os.getenv(
        "ALLOWED_ORIGINS",
        "http://localhost:5173,http://localhost:4173,http://127.0.0.1:4173",
    )
    allowed_origins = tuple(o.strip() for o in origins_raw.split(",") if o.strip())

    raw_samesite = os.getenv("COOKIE_SAMESITE", "lax").strip().lower()
    cookie_samesite = raw_samesite if raw_samesite in {"lax", "strict", "none"} else "lax"

    return ServerSettings(
        gemini_api_key=os.getenv("GEMINI_API_KEY", "").strip(),
        gemini_model=os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite").strip(),
        api_access_token=os.getenv("API_ACCESS_TOKEN", "").strip(),
        allowed_origins=allowed_origins,
        rate_limit_rpm=max(1, int(os.getenv("RATE_LIMIT_RPM", "12"))),
        auth_rate_limit_rpm=max(1, int(os.getenv("AUTH_RATE_LIMIT_RPM", "10"))),
        request_timeout_seconds=max(2.0, float(os.getenv("REQUEST_TIMEOUT_SECONDS", "15"))),
        max_retries=max(0, min(2, int(os.getenv("MAX_RETRIES", "1")))),
        database_url=os.getenv("DATABASE_URL", "sqlite:///./khataflow_dev.db").strip(),
        cookie_secure=_parse_bool(os.getenv("COOKIE_SECURE", "true"), default=True),
        session_days=max(1, min(365, int(os.getenv("SESSION_DAYS", "90")))),
        cookie_samesite=cookie_samesite,
        admin_username=os.getenv("ADMIN_USERNAME", "").strip().lower(),
        admin_password=os.getenv("ADMIN_PASSWORD", "").strip(),
        vapid_public_key=os.getenv("VAPID_PUBLIC_KEY", "").strip(),
        vapid_private_key=os.getenv("VAPID_PRIVATE_KEY", "").strip(),
        vapid_subject=os.getenv("VAPID_SUBJECT", "mailto:admin@khataflow.local").strip(),
        cron_secret=os.getenv("CRON_SECRET", "").strip(),
    )
