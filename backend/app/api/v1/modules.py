"""Modules: the hub list and module runs on the saved twin."""

from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Path, Request
from fastapi.concurrency import run_in_threadpool

from app import runs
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
    if module.get("status") not in RUNNABLE:
        raise ApiError(422, "UNPROCESSABLE", "This module is coming soon.")
    return module


# "beta" modules (Child Safety, #167) run like available ones; the app labels them.
RUNNABLE = ("available", "beta")


def run_engine(module_id: str, request: Request) -> str | None:
    """SAFETWIN_ENGINE switches the earthquake engine only; any other module runs its own
    default engine (Child Safety: ``static_rules``), so its key and result never change
    with the earthquake switch."""
    return request.app.state.settings.safetwin_engine if module_id == "earthquake" else None


@router.get("/modules", operation_id="listModules")
async def list_modules() -> dict[str, Any]:
    return fixture("modules")


def _twin_for_run(module_id: str, body: ModuleRunRequest, store: SessionStore) -> dict[str, Any]:
    require_available_module(module_id)
    session = require_session(store, body.sessionId)
    if session.twin is None:
        raise ApiError(422, "UNPROCESSABLE", "Save the confirmed room before running a module.")
    return store.twin(body.sessionId) or {}


@router.post("/modules/{moduleId}/run", operation_id="runModule")
async def run_module(
    module_id: ModuleIdPath, body: ModuleRunRequest, store: Store, request: Request
) -> dict[str, Any]:
    twin = _twin_for_run(module_id, body, store)
    payload = body.model_dump(mode="json", exclude_none=True)
    engine = run_engine(module_id, request)
    # MuJoCo runs take seconds: keep them off the event loop.
    result = await run_in_threadpool(
        runs.run, request.app.state.run_cache, module_id, twin, payload, engine,
        _extras(request, twin, engine), request.app.state.poses,
    )  # fmt: skip
    store.add_run(body.sessionId, result)
    return result


@router.post("/modules/{moduleId}/compare", operation_id="compareRuns")
async def compare_runs(
    module_id: ModuleIdPath, body: ModuleRunRequest, store: Store, request: Request
) -> dict[str, Any]:
    """Baseline vs. the given interventions: same twin, scenario, seed and profile."""
    twin = _twin_for_run(module_id, body, store)
    payload = body.model_dump(mode="json", exclude_none=True)
    names = {o["id"]: o.get("displayName") or o.get("label") or o["id"] for o in twin["objects"]}
    engine = run_engine(module_id, request)
    result = await run_in_threadpool(
        runs.compare, request.app.state.run_cache, module_id, twin, payload, names,
        engine, _extras(request, twin, engine), request.app.state.poses,
    )  # fmt: skip
    # Both runs can be analysed by the agent afterwards (the "after" screen).
    store.add_run(body.sessionId, result["baseline"])
    store.add_run(body.sessionId, result["withInterventions"])
    return result


def _extras(request: Request, twin: dict[str, Any], engine: str | None) -> dict[str, Any] | None:
    """``physics_mujoco`` inputs (#89): the twin's GLBs from the asset store and the CoACD
    hull cache under ``DATA_DIR``. Objects without a stored mesh are simulated as boxes."""
    if engine != "physics_mujoco":
        return None
    assets = request.app.state.assets
    meshes: dict[str, Any] = {}
    for obj in twin.get("objects", []):
        url = (obj.get("asset") or {}).get("url") or ""
        path = assets.path(url.rsplit("/", 1)[-1]) if url else None
        if path is not None:
            meshes[obj["id"]] = path
    settings = request.app.state.settings
    # Passed only if the library accepts it (simulation #116); None keeps its default.
    return {
        "meshes": meshes,
        "cache_dir": settings.data_dir / "hulls",
        "coacd_budget_s": settings.coacd_budget_s,
    }


@router.get("/runs/{runId}.poses.json", operation_id="getRunPoses")
async def get_run_poses(request: Request, run_id: Annotated[str, Path(alias="runId")]):
    """``poses.v2`` keyframes of a ``physics_mujoco`` run (``playback.keyframesUrl``)."""
    poses = request.app.state.poses.get(run_id)
    if poses is None:
        raise ApiError(404, "NOT_FOUND", "No playback is available for this run.")
    return poses
