"""Modules: the hub list and module runs on the saved twin."""

from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Path

from app import simulation
from app.api.v1.deps import get_store, require_session
from app.contracts import fixture
from app.errors import ApiError
from app.models import MODULE_ID, ModuleRunRequest
from app.store import SessionStore

router = APIRouter(tags=["modules"])

ModuleIdPath = Annotated[str, Path(alias="moduleId", pattern=MODULE_ID)]
Store = Annotated[SessionStore, Depends(get_store)]


def module_summaries() -> list[dict[str, Any]]:
    return fixture("modules")["modules"]


def require_available_module(module_id: str) -> dict[str, Any]:
    module = next((m for m in module_summaries() if m["id"] == module_id), None)
    if module is None:
        raise ApiError(404, "NOT_FOUND", "This module does not exist.")
    if module.get("status") != "available":
        raise ApiError(422, "UNPROCESSABLE", "This module is coming soon.")
    return module


@router.get("/modules", operation_id="listModules")
async def list_modules() -> dict[str, Any]:
    return fixture("modules")


@router.post("/modules/{moduleId}/run", operation_id="runModule")
async def run_module(
    module_id: ModuleIdPath, body: ModuleRunRequest, store: Store
) -> dict[str, Any]:
    require_available_module(module_id)
    session = require_session(store, body.sessionId)
    if session.twin is None:
        raise ApiError(422, "UNPROCESSABLE", "Save the confirmed room before running a module.")
    request = body.model_dump(mode="json", exclude_none=True)
    result = simulation.run_module(module_id, store.twin(body.sessionId) or {}, request)
    store.add_run(body.sessionId, result)
    return result
