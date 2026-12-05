"""Rooms: photo analysis (demo fixture), the confirmed twin, and whole-room 3D jobs."""

from __future__ import annotations

import re
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Path, Request

from app.api.v1.deps import get_store, require_session
from app.contracts import fixture
from app.errors import ApiError
from app.models import SESSION_ID, RoomSession
from app.photos import read_analyze_form
from app.store import SessionStore, new_session_id

router = APIRouter(tags=["rooms"])

SessionIdPath = Annotated[str, Path(alias="sessionId", pattern=SESSION_ID)]
Store = Annotated[SessionStore, Depends(get_store)]


@router.post("/rooms/analyze", operation_id="analyzeRoom")
async def analyze_room(request: Request, store: Store) -> dict[str, Any]:
    """Returns the demo room analysis (SAM 3 detection runs in ``/reconstruct``).

    A photo, if sent, is held in memory for this session's reconstruction only.
    """
    form = await read_analyze_form(request)
    session_id = form.session_id
    if not (session_id and re.match(SESSION_ID, session_id) and store.get(session_id)):
        session_id = new_session_id()
    if store.twin(session_id) is None:
        twin = fixture("demo-room")
        twin["sessionId"] = session_id
        store.put_twin(session_id, twin)
    store.set_photo(session_id, form.photo)

    analysis = fixture("room-analysis.demo")
    analysis["sessionId"] = session_id
    analysis["modelRun"] = {"provider": "fixture", "status": "mock", "latencyMs": None}
    return analysis


@router.put("/rooms/{sessionId}", operation_id="saveTwin")
async def save_twin(session_id: SessionIdPath, body: RoomSession, store: Store) -> dict[str, Any]:
    if body.sessionId != session_id:
        raise ApiError(422, "UNPROCESSABLE", "The sessionId in the body does not match the URL.")
    ids = [o.id for o in body.objects]
    if len(ids) != len(set(ids)):
        raise ApiError(422, "UNPROCESSABLE", "Object ids must be unique.")
    twin = body.model_dump(mode="json")
    store.put_twin(session_id, twin)
    return twin


@router.get("/rooms/{sessionId}", operation_id="getTwin")
async def get_twin(session_id: SessionIdPath, store: Store) -> dict[str, Any]:
    session = require_session(store, session_id)
    if session.twin is None:
        raise ApiError(404, "NOT_FOUND", "This session has no saved room yet.")
    return store.twin(session_id) or {}
