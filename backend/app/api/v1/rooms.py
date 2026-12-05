"""Rooms: photo analysis (demo fixture for now) and the user-confirmed twin."""

from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Path, Request

from app.api.v1.deps import get_store, require_session
from app.contracts import fixture
from app.errors import ApiError
from app.models import SESSION_ID, RoomSession
from app.store import SessionStore, new_session_id

router = APIRouter(tags=["rooms"])

MAX_UPLOAD_BYTES = 10 * 1024 * 1024
SessionIdPath = Annotated[str, Path(alias="sessionId", pattern=SESSION_ID)]
Store = Annotated[SessionStore, Depends(get_store)]


async def _drain_upload(request: Request) -> None:
    """Enforce the upload limit and discard the bytes (photos are never stored, spec §11).

    Fixture mode does not look at the photo. Parsing the multipart fields (image,
    sessionId, useDemo) arrives with the live SAM adapter (#34).
    """
    content_type = request.headers.get("content-type", "")
    if not content_type.startswith("multipart/form-data"):
        raise ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Send the photo as multipart/form-data.")
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > MAX_UPLOAD_BYTES:
        raise ApiError(413, "PAYLOAD_TOO_LARGE", "The photo is too large (max 10 MB).")
    received = 0
    async for chunk in request.stream():
        received += len(chunk)
        if received > MAX_UPLOAD_BYTES:
            raise ApiError(413, "PAYLOAD_TOO_LARGE", "The photo is too large (max 10 MB).")


@router.post("/rooms/analyze", operation_id="analyzeRoom")
async def analyze_room(request: Request, store: Store) -> dict[str, Any]:
    await _drain_upload(request)
    session_id = new_session_id()
    twin = fixture("demo-room")
    twin["sessionId"] = session_id
    store.put_twin(session_id, twin)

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
