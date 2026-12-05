from __future__ import annotations

from fastapi import Request

from app.errors import ApiError
from app.store import Session, SessionStore


def get_store(request: Request) -> SessionStore:
    return request.app.state.store


def require_session(store: SessionStore, session_id: str) -> Session:
    session = store.get(session_id)
    if session is None:
        raise ApiError(404, "NOT_FOUND", "This session was not found. Start a new scan.")
    return session
