"""Public, module-aware entry point for the backend (issue #18, spec §6.1, §7.5).

The backend's module loader calls :func:`run_module`. Safety Modules are data
(``simulation/modules/<id>/module.json``). This function dispatches each one to its
deterministic engine; no module is hard-coded here.

Errors (all ``ValueError`` subclasses, so the backend can map them):

* :class:`UnknownModuleError`: no such module (→ 404).
* :class:`InvalidRunRequestError`: scenario or intervention not allowed by the module (→ 422).
* :class:`UnsupportedEngineError`: the module names an engine not implemented yet (→ 422).
* ``PhysicsShakeInputError``: room or scenario values the engine can't use (→ 422).
"""

from __future__ import annotations

import copy
import json
import re
from pathlib import Path
from typing import Any, Callable, Dict, List, Mapping

from safetwin_sim.engines import physics_shake as ps

MODULES_DIR = Path(__file__).resolve().parent.parent / "modules"
"""``simulation/modules/``. Each module is ``<id>/module.json``."""

_MODULE_ID = re.compile(r"^[a-z][a-z0-9_]*$")

NOT_MODELLED_LIMITATION = "Interventions not modelled by this engine version: {}."


class UnknownModuleError(LookupError, ValueError):
    """The requested module does not exist."""


class InvalidRunRequestError(ValueError):
    """The run request does not fit the module (scenario, interventions)."""


class UnsupportedEngineError(ValueError):
    """The module's engine has no implementation yet."""


def list_module_ids() -> List[str]:
    """Ids of all modules that have a ``module.json``, sorted."""
    return sorted(p.parent.name for p in MODULES_DIR.glob("*/module.json"))


def load_module(module_id: str) -> Dict[str, Any]:
    """Return the parsed ``module.json`` of ``module_id`` (a fresh copy each call)."""
    if not isinstance(module_id, str) or not _MODULE_ID.match(module_id):
        raise UnknownModuleError(f"invalid module id: {module_id!r}")
    path = MODULES_DIR / module_id / "module.json"
    if not path.is_file():
        raise UnknownModuleError(f"unknown module: {module_id!r}")
    return json.loads(path.read_text(encoding="utf-8"))


def run_module(
    module_id: str,
    room_session: Mapping[str, Any],
    run_request: Mapping[str, Any],
) -> Dict[str, Any]:
    """Run a Safety Module on a room twin and return a ``ModuleRunResult`` dict.

    Args:
        module_id: e.g. ``"earthquake"``.
        room_session: the twin (``contracts/schemas/room-session.schema.json``).
        run_request: ``contracts/schemas/module-run-request.schema.json``. A ``scenario``
            that names a preset ``id`` without ``groundMotion`` is completed from the
            module's preset. A scenario with its own ``groundMotion`` is used as given
            (the engine validates it).

    Returns:
        A dict valid against ``module-run-result.schema.json``. The same inputs give
        the same output, including ``runId``.
    """
    module = load_module(module_id)
    engine = module.get("engine")
    runner = _ENGINES.get(engine)
    if runner is None:
        raise UnsupportedEngineError(f"engine {engine!r} of module {module_id!r} is not available")
    interventions = _checked_interventions(module, run_request.get("interventions") or [])
    return runner(module, room_session, run_request, interventions)


# --- Engines --------------------------------------------------------------------------


def _run_physics_shake(
    module: Mapping[str, Any],
    room_session: Mapping[str, Any],
    run_request: Mapping[str, Any],
    interventions: List[Dict[str, Any]],
) -> Dict[str, Any]:
    scenario = _resolve_scenario(module, run_request.get("scenario"))
    result = ps.run_physics_shake(room_session, scenario, interventions, module_id=module["id"])
    handled = {ps.ANCHORING_INTERVENTION, ps.MOVE_INTERVENTION}
    unmodelled = sorted({i["type"] for i in interventions} - handled)
    if unmodelled:
        result["summary"]["limitations"].append(
            NOT_MODELLED_LIMITATION.format(", ".join(unmodelled))
        )
    return result


_ENGINES: Dict[str, Callable[..., Dict[str, Any]]] = {"physics_shake": _run_physics_shake}


# --- Request checks -------------------------------------------------------------------


def _resolve_scenario(module: Mapping[str, Any], scenario: Any) -> Dict[str, Any]:
    if not isinstance(scenario, Mapping):
        raise InvalidRunRequestError(f"module {module['id']!r} needs a scenario")
    scenario = copy.deepcopy(dict(scenario))
    if "groundMotion" not in scenario:
        preset = next(
            (s for s in module.get("scenarios", []) if s["id"] == scenario.get("id")), None
        )
        if preset is None:
            presets = ", ".join(s["id"] for s in module.get("scenarios", []))
            raise InvalidRunRequestError(
                f"scenario {scenario.get('id')!r} has no groundMotion and is not a preset "
                f"({presets})"
            )
        scenario = {**copy.deepcopy(preset), **scenario, "groundMotion": preset["groundMotion"]}
    return scenario


def _checked_interventions(module: Mapping[str, Any], interventions: Any) -> List[Dict[str, Any]]:
    if not isinstance(interventions, list):
        raise InvalidRunRequestError("interventions must be a list")
    allowed = set(module.get("interventions", []))
    checked = []
    for item in interventions:
        if not isinstance(item, Mapping) or item.get("type") not in allowed:
            kind = item.get("type") if isinstance(item, Mapping) else item
            raise InvalidRunRequestError(
                f"intervention {kind!r} is not allowed for module {module['id']!r}"
            )
        checked.append(dict(item))
    return checked
