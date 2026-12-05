"""Adapter to the ``simulation/`` library (``safetwin_sim``), via its public interface only.

``safetwin_sim`` is stdlib-only. If it is not installed in the environment, the repo's
``simulation/`` folder is put on ``sys.path``. If it still cannot be imported, the backend
keeps working and the earthquake baseline is served from the deterministic demo fixture.
"""

from __future__ import annotations

import importlib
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


def run_module(module_id: str, twin: dict[str, Any], request: dict[str, Any]) -> dict[str, Any]:
    """Run a module and return a ``ModuleRunResult``; map library errors to API errors."""
    if _sim is None:
        return _fixture_run(module_id, request)
    try:
        return _sim.run_module(module_id, twin, request)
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
