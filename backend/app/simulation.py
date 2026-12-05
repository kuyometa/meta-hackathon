"""Adapter to the ``simulation/`` library (``safetwin_sim``), via its public interface only.

``safetwin_sim`` is stdlib-only. If it is not installed in the environment, the repo's
``simulation/`` folder is put on ``sys.path``. If it still cannot be imported, the backend
keeps working and the earthquake baseline is served from the deterministic demo fixture.
"""

from __future__ import annotations

import importlib
import inspect
import logging
import sys
from types import ModuleType
from typing import Any

from app.contracts import REPO_ROOT, fixture
from app.errors import ApiError

logger = logging.getLogger("safetwin.simulation")

SIMULATION_DIR = REPO_ROOT / "simulation"


def _import_sim() -> ModuleType | None:
    try:
        return importlib.import_module("safetwin_sim")
    except ImportError:
        pass
    if SIMULATION_DIR.is_dir() and str(SIMULATION_DIR) not in sys.path:
        sys.path.append(str(SIMULATION_DIR))
        try:
            return importlib.import_module("safetwin_sim")
        except ImportError:
            pass
    logger.warning("safetwin_sim not importable; module runs use the demo fixture")
    return None


_sim: ModuleType | None = _import_sim()


def available() -> bool:
    return _sim is not None


def perception() -> tuple[ModuleType, ModuleType] | None:
    """``(safetwin_sim.perception, safetwin_sim.layout_fix)``, or ``None`` if unavailable."""
    if _sim is None:
        return None
    try:
        return (
            importlib.import_module("safetwin_sim.perception"),
            importlib.import_module("safetwin_sim.layout_fix"),
        )
    except ImportError:
        return None


FALLBACK_ENGINE = "physics_shake"


def _accepts_engine() -> bool:
    try:
        return "engine" in inspect.signature(_sim.run_module).parameters  # type: ignore[union-attr]
    except (TypeError, ValueError):
        return False


def _module_engine(module_id: str) -> str | None:
    try:
        return _sim.load_module(module_id).get("engine")  # type: ignore[union-attr]
    except Exception:  # noqa: BLE001 - the run call reports module errors itself
        return None


def _call(
    module_id: str, twin: dict[str, Any], request: dict[str, Any], engine: str | None
) -> dict[str, Any]:
    sim = _sim
    if sim is None:  # run_module checks this first; kept for type narrowing
        raise RuntimeError("safetwin_sim is not available")
    if engine is None:
        return sim.run_module(module_id, twin, request)
    if _accepts_engine():
        return sim.run_module(module_id, twin, request, engine=engine)
    # A library without the engine parameter runs its module default; say so if it differs.
    result = sim.run_module(module_id, twin, request)
    if result.get("engine") != engine:
        result["summary"]["limitations"].append(_fallback_note(engine, result.get("engine")))
    return result


def _fallback_note(requested: str | None, used: str | None) -> str:
    return (
        f"The {requested or 'module'} engine is not available on this server; this run used "
        f"the {used} fallback engine."
    )


def run_module(
    module_id: str,
    twin: dict[str, Any],
    request: dict[str, Any],
    engine: str | None = None,
) -> dict[str, Any]:
    """Run a module and return a ``ModuleRunResult``; map library errors to API errors.

    ``engine`` (``SAFETWIN_ENGINE``, the 20:00 switch) overrides the module default when
    the library supports it. If the chosen engine is unavailable (e.g. ``mujoco`` not
    installed), the run uses ``physics_shake`` and says so in ``summary.limitations``;
    the result's ``engine`` field always names the engine that actually ran.
    """
    if _sim is None:
        return _fixture_run(module_id, request)
    try:
        try:
            return _call(module_id, twin, request, engine)
        except _sim.UnsupportedEngineError:
            wanted = engine or _module_engine(module_id)
            if wanted == FALLBACK_ENGINE:
                raise
            logger.warning("engine %s unavailable, using %s", wanted, FALLBACK_ENGINE)
            result = _call(module_id, twin, request, FALLBACK_ENGINE)
            note = _fallback_note(wanted, result.get("engine"))
            if note not in result["summary"]["limitations"]:
                result["summary"]["limitations"].append(note)
            return result
    except _sim.UnknownModuleError as exc:
        raise ApiError(404, "NOT_FOUND", "This module does not exist.") from exc
    except ValueError as exc:
        # InvalidRunRequestError, UnsupportedEngineError, PhysicsShakeInputError: the
        # message names a scenario, intervention or field, never user data or internals.
        detail = str(exc)[:200]
        raise ApiError(422, "UNPROCESSABLE", f"The run could not be processed: {detail}") from exc


def _fixture_run(module_id: str, request: dict[str, Any]) -> dict[str, Any]:
    if module_id == "earthquake" and not request.get("interventions"):
        return fixture("earthquake.run")
    raise ApiError(
        422,
        "UNPROCESSABLE",
        "The simulation engine is not available right now. Try the demo room baseline.",
        retryable=True,
        fallback_available=True,
    )
