"""SafeTwin AI backend: FastAPI application for API v1.

Run locally (reachable by a phone on the same Wi-Fi):
    uvicorn app.main:app --host 0.0.0.0 --port 8000
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable

from fastapi import APIRouter, FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1 import router as v1_router
from app.config import Settings, get_settings
from app.contracts import DEMO_SESSION_ID, fixture
from app.errors import REQUEST_ID_HEADER, install_error_handlers, request_id_of
from app.store import SessionStore

API_VERSION = "v1"
API_PREFIX = f"/api/{API_VERSION}"

system_router = APIRouter(tags=["system"])


@system_router.get("/health", operation_id="getHealth", summary="Liveness check")
async def health() -> dict[str, str]:
    return {"status": "ok", "apiVersion": API_VERSION}


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    app = FastAPI(
        title="SafeTwin AI API",
        version="1.0.0",
        docs_url=f"{API_PREFIX}/docs",
        openapi_url=f"{API_PREFIX}/openapi.json",
        redoc_url=None,
    )
    app.state.settings = settings

    @app.middleware("http")
    async def add_request_id(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        request_id = request_id_of(request)
        response = await call_next(request)
        response.headers[REQUEST_ID_HEADER] = request_id
        return response

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_origin_regex=settings.cors_origin_regex,
        allow_methods=["GET", "POST", "PUT", "OPTIONS"],
        allow_headers=["*"],
        expose_headers=[REQUEST_ID_HEADER],
    )
    install_error_handlers(app)
    app.include_router(system_router, prefix=API_PREFIX)
    app.include_router(v1_router, prefix=API_PREFIX)

    # In-memory sessions, seeded with the demo room under its fixture id (sess_demo_01).
    app.state.store = SessionStore()
    app.state.store.put_twin(DEMO_SESSION_ID, fixture("demo-room"))
    return app


app = create_app()
