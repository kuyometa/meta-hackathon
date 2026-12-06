"""Public, module-aware entry point for the backend (issue #18, spec §6.1, §7.5).

The backend's module loader calls :func:`run_module`. Safety Modules are data
(``simulation/modules/<id>/module.json``). This function dispatches each one to its
deterministic engine; no module is hard-coded here.

Errors (all ``ValueError`` subclasses, so the backend can map them):

* :class:`UnknownModuleError`: no such module (→ 404).
* :class:`InvalidRunRequestError`: scenario or intervention not allowed by the module (→ 422).
* :class:`UnsupportedEngineError`: the module names an engine not implemented yet (→ 422).
* ``PhysicsShakeInputError`` / ``PhysicsMujocoInputError``: room or scenario values the
  engine can't use (→ 422).

Engines: the module's ``engine`` by default; ``engine=`` overrides it (the backend's
``SAFETWIN_ENGINE`` switch, #46). ``physics_mujoco`` needs ``mujoco``, ``coacd`` and
``trimesh`` (``simulation/pyproject.toml``); they are imported only when that engine
runs, and their absence raises :class:`UnsupportedEngineError` so the backend falls back
to ``physics_shake``. ``physics_mujoco`` results and their ``poses.v2`` are kept in a
small in-process cache keyed by ``runId`` (a hash of twin, meshes, scenario, seed and
interventions); :func:`get_poses` returns the poses for a run.
"""

from __future__ import annotations

import copy
import json
import re
import threading
from collections import OrderedDict
from pathlib import Path
from typing import Any, Callable, Dict, List, Mapping, Optional, Tuple

from safetwin_sim.engines import physics_shake as ps

MODULES_DIR = Path(__file__).resolve().parent.parent / "modules"
"""``simulation/modules/``. Each module is ``<id>/module.json``."""

_MODULE_ID = re.compile(r"^[a-z][a-z0-9_]*$")

NOT_MODELLED_LIMITATION = "Interventions not modelled by this engine version: {}."

MOTION_PRESETS: Dict[str, Dict[str, Any]] = {
    preset_id: {
        "type": "synthetic_floor",
        "peakFloorAccelG": peak,
        "frequencyHz": 0.75,
        "azimuthDeg": 40,
        "seed": 42,
        "record": None,
    }
    for preset_id, peak in (
        ("shake_training_light_v1", 0.2),
        ("shake_training_medium_v1", 0.5),
        ("shake_training_strong_v1", 0.8),
    )
}
"""``scenario.motion`` for the module presets when a request has none (physics_mujoco).
Peaks: the training levels in contracts ``floorMotion.peakFloorAccelG`` (Light 0.2,
Moderate 0.5, Strong 0.8 g). Frequency, azimuth and seed: the leader's request fixture
``contracts/fixtures/earthquake.run-request.mujoco.json``. To move into ``module.json``
once the hub fixture (``contracts/fixtures/modules.json``) carries ``motion``."""

MAX_CACHED_RUNS = 32


class UnknownModuleError(LookupError, ValueError):
    """The requested module does not exist."""


class InvalidRunRequestError(ValueError):
    """The run request does not fit the module (scenario, interventions)."""


class UnsupportedEngineError(ValueError):
    """The module's engine has no implementation yet."""


class PhysicsMujocoInputError(ValueError):
    """The room or scenario cannot be simulated by ``physics_mujoco`` as given."""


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
    *,
    engine: Optional[str] = None,
    meshes: Optional[Mapping[str, Any]] = None,
    cache_dir: Optional[Path] = None,
    coacd_budget_s: Optional[float] = None,
) -> Dict[str, Any]:
    """Run a Safety Module on a room twin and return a ``ModuleRunResult`` dict.

    Args:
        module_id: e.g. ``"earthquake"``.
        room_session: the twin (``contracts/schemas/room-session.schema.json``).
        run_request: ``contracts/schemas/module-run-request.schema.json``. A ``scenario``
            that names a preset ``id`` without ``groundMotion`` is completed from the
            module's preset. A scenario with its own ``groundMotion`` is used as given
            (the engine validates it).
        engine: run this engine instead of the module's default (``physics_shake`` or
            ``physics_mujoco``).
        meshes: ``physics_mujoco`` only: ``{objectId: GLB bytes or path}``, the
            normalized meshes (#32). Objects without one are simulated as boxes.
        cache_dir: ``physics_mujoco`` only: directory for the CoACD hull cache (#54).
        coacd_budget_s: ``physics_mujoco`` only: CoACD time budget per mesh; ``None`` is
            ``physics_prep.collision.BUDGET_S`` (20 s, live requests). Offline/demo builds
            pass ``OFFLINE_BUDGET_S`` (180 s). A mesh over budget falls back to its box.
            The budget is not part of ``runId``.

    Returns:
        A dict valid against ``module-run-result.schema.json``. The same inputs give
        the same output, including ``runId``.
    """
    module = load_module(module_id)
    engine = engine or module.get("engine")
    runner = _ENGINES.get(engine)
    if runner is None:
        raise UnsupportedEngineError(f"engine {engine!r} of module {module_id!r} is not available")
    interventions = _checked_interventions(module, run_request.get("interventions") or [])
    if engine == "physics_mujoco":
        return _run_physics_mujoco(
            module,
            room_session,
            run_request,
            interventions,
            meshes=meshes,
            cache_dir=cache_dir,
            coacd_budget_s=coacd_budget_s,
        )
    return runner(module, room_session, run_request, interventions)


def get_poses(run_id: str) -> Optional[Dict[str, Any]]:
    """``poses.v2`` of a recent ``physics_mujoco`` run in this process, or ``None``."""
    with _CACHE_LOCK:
        hit = _RUN_CACHE.get(run_id)
        return copy.deepcopy(hit[1]) if hit else None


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


def _run_static_rules(
    module: Mapping[str, Any],
    room_session: Mapping[str, Any],
    run_request: Mapping[str, Any],
    interventions: List[Dict[str, Any]],
) -> Dict[str, Any]:
    """Child Safety rule checks (#166): no scenario, findings only."""
    from safetwin_sim.engines.static_rules import run_static_rules

    profile = run_request.get("profile") or {}
    for field in module.get("profileInputs", []):
        value = profile.get(field["key"])
        if value is None:
            if field.get("required"):
                raise InvalidRunRequestError(f"profile.{field['key']} is required")
            continue
        if field.get("type") == "integer" and (
            isinstance(value, bool)
            or not isinstance(value, int)
            or not field.get("min", value) <= value <= field.get("max", value)
        ):
            raise InvalidRunRequestError(
                f"profile.{field['key']} must be an integer in "
                f"[{field.get('min')}, {field.get('max')}], got {value!r}"
            )
    result = run_static_rules(room_session, profile, interventions, module_id=module["id"])
    unmodelled = sorted({i["type"] for i in interventions} - {"anchor_assumed", "move_object"})
    if unmodelled:
        result["summary"]["limitations"].append(
            NOT_MODELLED_LIMITATION.format(", ".join(unmodelled))
        )
    return result


def _run_reach_and_path(
    module: Mapping[str, Any],
    room_session: Mapping[str, Any],
    run_request: Mapping[str, Any],
    interventions: List[Dict[str, Any]],
) -> Dict[str, Any]:
    """Accessibility rule checks (#176): no scenario, findings only."""
    from safetwin_sim.engines.reach_and_path import run_reach_and_path

    return run_reach_and_path(
        room_session, run_request.get("profile") or {}, interventions, module_id=module["id"]
    )


_RUN_CACHE: OrderedDict[str, Tuple[Dict[str, Any], Dict[str, Any]]] = OrderedDict()
_CACHE_LOCK = threading.Lock()


def _run_physics_mujoco(
    module: Mapping[str, Any],
    room_session: Mapping[str, Any],
    run_request: Mapping[str, Any],
    interventions: List[Dict[str, Any]],
    *,
    meshes: Optional[Mapping[str, Any]] = None,
    cache_dir: Optional[Path] = None,
    coacd_budget_s: Optional[float] = None,
) -> Dict[str, Any]:
    try:
        from safetwin_sim.engines.physics_mujoco import room_run
    except ImportError as exc:  # mujoco / coacd / trimesh not installed
        raise UnsupportedEngineError(
            f"engine 'physics_mujoco' is not available ({exc.name or 'dependency'} missing)"
        ) from exc
    scenario = _resolve_scenario(module, run_request.get("scenario"))
    if "motion" not in scenario:
        preset = MOTION_PRESETS.get(str(scenario.get("id")))
        if preset is None:
            raise InvalidRunRequestError(
                f"scenario {scenario.get('id')!r} has no motion for physics_mujoco"
            )
        scenario["motion"] = copy.deepcopy(preset)
    run_id = room_run.derive_run_id(module["id"], room_session, scenario, interventions, meshes)
    with _CACHE_LOCK:
        hit = _RUN_CACHE.get(run_id)
        if hit is not None:
            _RUN_CACHE.move_to_end(run_id)
            return copy.deepcopy(hit[0])
    result, poses = room_run.run_physics_mujoco(
        room_session,
        scenario,
        interventions,
        module_id=module["id"],
        meshes=meshes,
        cache_dir=cache_dir,
        coacd_budget_s=coacd_budget_s,
    )
    with _CACHE_LOCK:
        _RUN_CACHE[run_id] = (copy.deepcopy(result), poses)
        while len(_RUN_CACHE) > MAX_CACHED_RUNS:
            _RUN_CACHE.popitem(last=False)
    return result


_ENGINES: Dict[str, Callable[..., Dict[str, Any]]] = {
    "physics_shake": _run_physics_shake,
    "physics_mujoco": _run_physics_mujoco,
    "static_rules": _run_static_rules,
    "reach_and_path": _run_reach_and_path,
}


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
