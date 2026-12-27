"""FastAPI application: optional Gemini LLM proxy (Phase 5) + multi-user sync (Phase 6).

Privacy guarantee: never logs request bodies, prompts, passwords, or expense data.
"""

from __future__ import annotations

from datetime import datetime, timezone
import logging
from typing import Optional

from fastapi import Cookie, Depends, FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import select

from .admin_routes import build_admin_router, ensure_admin_user
from .auth import SESSION_COOKIE_NAME, extract_session_token, hash_session_token
from .config import ServerSettings, load_settings
from .database import Base, build_engine, build_session_factory
from .household_routes import build_household_router
from .import_routes import build_import_router
from .llm import GeminiLLMClient, LLMProvider, LLMServiceError
from .models import UserSession
from .push_routes import build_push_router
from .schemas import (
    AskDataQuery,
    AskDataRequest,
    InsightsRequest,
    InsightsResponse,
    QuickAddDraft,
    QuickAddRequest,
    RagChatRequest,
    RagChatResponse,
)
from .security import SlidingWindowRateLimiter, verify_access_token
from .sync_routes import build_sync_router

logger = logging.getLogger("khataflow.api")


def create_app(
    settings: Optional[ServerSettings] = None,
    llm_provider: Optional[LLMProvider] = None,
    init_db: bool = True,
) -> FastAPI:
    cfg = settings or load_settings()
    provider: LLMProvider = llm_provider or GeminiLLMClient(cfg)
    limiter = SlidingWindowRateLimiter(max_requests=cfg.rate_limit_rpm, window_seconds=60.0)

    engine = build_engine(cfg.database_url)
    session_factory = build_session_factory(engine)
    if init_db:
        Base.metadata.create_all(bind=engine)
        if cfg.admin_username and cfg.admin_password:
            ensure_admin_user(session_factory, cfg.admin_username, cfg.admin_password)

    app = FastAPI(title="KhataFlow API", version="0.2.0", docs_url="/docs")

    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(cfg.allowed_origins),
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "X-Access-Token", "X-CSRF-Token", "Authorization"],
    )

    def require_auth_and_rate_limit(
        request: Request,
        x_access_token: Optional[str] = Header(default=None, alias="X-Access-Token"),
        kf_session: Optional[str] = Cookie(default=None, alias=SESSION_COOKIE_NAME),
        authorization: Optional[str] = Header(default=None, alias="Authorization"),
    ) -> None:
        authorized = verify_access_token(x_access_token, cfg.api_access_token)
        raw_session = extract_session_token(kf_session, authorization)
        if not authorized and raw_session:
            token_hash = hash_session_token(raw_session)
            with session_factory() as db:
                sess = db.execute(
                    select(UserSession).where(UserSession.token_hash == token_hash)
                ).scalar_one_or_none()
                if sess:
                    exp = (
                        sess.expires_at.replace(tzinfo=timezone.utc)
                        if sess.expires_at.tzinfo is None
                        else sess.expires_at.astimezone(timezone.utc)
                    )
                    authorized = exp > datetime.now(timezone.utc)

        if not authorized:
            raise HTTPException(
                status_code=401,
                detail={"code": "unauthorized", "message": "Invalid or missing access token."},
            )
        client_key = request.client.host if request.client else "unknown"
        allowed, retry_after = limiter.allow(client_key)
        if not allowed:
            raise HTTPException(
                status_code=429,
                detail={
                    "code": "rate_limited",
                    "message": "Too many requests. Please wait a moment and try again.",
                    "retryAfter": retry_after,
                },
                headers={"Retry-After": str(retry_after)},
            )

    @app.exception_handler(LLMServiceError)
    async def handle_llm_error(_request: Request, exc: LLMServiceError) -> JSONResponse:
        # Log error code & status only — never prompts or expense data.
        logger.warning("llm_error code=%s status=%s", exc.code, exc.status_code)
        return JSONResponse(
            status_code=exc.status_code,
            content={"detail": {"code": exc.code, "message": exc.message}},
        )

    @app.get("/health")
    def health() -> dict[str, str | bool]:
        return {
            "status": "ok",
            "model": cfg.gemini_model,
            "configured": bool(cfg.gemini_api_key and cfg.api_access_token),
            "syncEnabled": True,
        }

    @app.post(
        "/api/llm/quick-add",
        response_model=QuickAddDraft,
        dependencies=[Depends(require_auth_and_rate_limit)],
    )
    def quick_add(req: QuickAddRequest) -> QuickAddDraft:
        return provider.parse_quick_add(req)

    @app.post(
        "/api/llm/ask",
        response_model=AskDataQuery,
        dependencies=[Depends(require_auth_and_rate_limit)],
    )
    def ask_data(req: AskDataRequest) -> AskDataQuery:
        return provider.parse_ask_query(req)

    @app.post(
        "/api/llm/insights",
        response_model=InsightsResponse,
        dependencies=[Depends(require_auth_and_rate_limit)],
    )
    def monthly_insights(req: InsightsRequest) -> InsightsResponse:
        return provider.generate_insights(req)

    @app.post(
        "/api/llm/rag-chat",
        response_model=RagChatResponse,
        dependencies=[Depends(require_auth_and_rate_limit)],
    )
    def rag_chat(req: RagChatRequest) -> RagChatResponse:
        return provider.rag_chat(req)

    # Phase 6 multi-user auth & incremental sync routes
    app.include_router(build_sync_router(cfg, session_factory))

    # Phase 7 PDF statement import route (pdfplumber)
    app.include_router(build_import_router())

    # Phase 8 1-to-1 Splitwise-style shared flatmate ledger routes
    app.include_router(build_household_router(session_factory, cfg))

    # Closed-app W3C Web Push (VAPID) notification routes
    app.include_router(build_push_router(cfg, session_factory))

    # Admin Console full permanent CRUD routes
    app.include_router(build_admin_router(cfg, session_factory))

    return app


app = create_app()
