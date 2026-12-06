"""Rooms: photo analysis (demo fixture + attribute estimates), the confirmed twin, assets."""

from __future__ import annotations

import copy
import re
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Path, Request
from fastapi.concurrency import run_in_threadpool

from app import attributes
from app.api.v1.deps import get_store, require_session
from app.contracts import SCANNED_ROOM, fixture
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
    scanned = form.use_demo and form.photo is None
    session_id = form.session_id
    if scanned:
        # The demo room keeps its own sessionId (#127): the app recognises it and sends the
        # exact requests its runs were recorded with, so they are served cached.
        session_id = _demo_twin(request)["sessionId"]
    elif not (session_id and re.match(SESSION_ID, session_id) and store.get(session_id)):
        session_id = new_session_id()
    if store.twin(session_id) is None or scanned:
        twin = _scanned_room(request) if scanned else fixture("demo-room")
        twin["sessionId"] = session_id
        store.put_twin(session_id, twin)
    store.set_photo(session_id, form.photo)

    analysis = _scanned_analysis(store.twin(session_id)) if scanned else (
        fixture("room-analysis.demo")
    )  # fmt: skip
    analysis["sessionId"] = session_id
    detection = {"provider": "fixture", "status": "mock", "latencyMs": None}
    analysis["modelRun"] = detection

    # Glimmer attribute estimates (#56) for the confirm-objects screen. Demo and
    # user-confirmed values are kept; the photo goes to the model only, never stored.
    image = form.photo.data_uri() if form.photo else None
    estimate = await run_in_threadpool(
        attributes.estimate,
        analysis["objects"],
        image,
        model=request.app.state.attribute_model,
    )
    analysis["objects"] = estimate.objects
    analysis["modelRuns"] = [detection, estimate.model_run]
    analysis["warnings"] = [*analysis.get("warnings", []), *estimate.warnings]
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


@router.get("/rooms/{sessionId}/assets", operation_id="getRoomAssets")
async def get_room_assets(session_id: SessionIdPath, store: Store) -> dict[str, Any]:
    """Room box, openings and per-object pose, size and mesh for the 3D view (spec §7.3).

    Mesh URLs are the ``/api/v1/assets/{id}`` URLs stored on the twin (#45); an object
    without a mesh gets ``asset.kind: primitive`` and the app draws the labelled box.
    """
    session = require_session(store, session_id)
    twin = store.twin(session_id) if session.twin is not None else None
    if twin is None:
        raise ApiError(404, "NOT_FOUND", "This session has no saved room yet.")
    return {
        "apiVersion": "v1",
        "sessionId": session_id,
        "source": twin.get("provenance", {}).get("pipelineSource", "demo"),
        "dimensionsM": {k: twin["room"]["dimensionsM"][k] for k in ("width", "length", "height")},
        "openings": twin.get("openings", []),
        "objects": [
            {
                "objectId": o["id"],
                "displayName": o.get("displayName") or o.get("label") or o["id"],
                "transform": o["transform"],
                "dimensionsM": o["dimensionsM"],
                "asset": o.get("asset") or {"kind": "primitive", "url": None},
            }
            for o in twin["objects"]
        ],
    }


def _demo_twin(request: Request) -> dict[str, Any]:
    """demo-v3, or the room in SAFETWIN_DEMO_ROOM_DIR when that is set."""
    local = getattr(request.app.state, "local_demo_room", None)
    return copy.deepcopy(local) if local is not None else fixture(SCANNED_ROOM)


def _scanned_room(request: Request) -> dict[str, Any]:
    """The scanned demo room (#80). A mesh missing from the asset store becomes a box."""
    twin = _demo_twin(request)
    assets = request.app.state.assets
    for obj in twin["objects"]:
        url = (obj.get("asset") or {}).get("url") or ""
        if url and assets.path(url.rsplit("/", 1)[-1]) is None:
            obj["asset"] = {"kind": "primitive", "url": None}
    twin["provenance"] = {**twin["provenance"], "pipelineSource": "demo"}
    return twin


def _scanned_analysis(twin: dict[str, Any] | None) -> dict[str, Any]:
    """A ``RoomAnalysis`` for the scanned room: its objects, labelled demo."""
    objects = copy.deepcopy((twin or {}).get("objects", []))
    return {
        "apiVersion": "v1",
        "sessionId": (twin or {}).get("sessionId", ""),
        "source": "demo",
        "objects": objects,
        "warnings": [
            "This is the scanned demo room. Sizes were estimated automatically; please "
            "check them before running a module."
        ],
        "modelRun": {"provider": "fixture", "status": "mock", "latencyMs": None},
    }
