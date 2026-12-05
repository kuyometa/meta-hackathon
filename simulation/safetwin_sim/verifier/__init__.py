"""Independent verifier (issue #53, spec §10, ADR-0004 §3).

For each tall, free-standing object the engine's tip / no-tip outcome is checked against
the analytic rocking-block model (:mod:`.rocking`) on the same floor motion, plus a
±20% mass sensitivity re-run of the engine. The verifier can only lower confidence:
``status`` is ``agree`` only when the engine and the analytic model agree **and** the
engine outcome does not flip at 0.8× or 1.2× mass. Otherwise it is ``uncertain``.

Output entries follow ``ModuleRunResult.verification[]`` (spec §7.5; contract v1.3,
PR #62): ``objectId``, ``engine``, ``analytic`` (``tip`` / ``no_tip``),
``massSensitivity`` (``stable`` / ``flips_at_-20%`` / ``flips_at_+20%`` / ``flips_both``
/ ``not_run``), ``status`` (``agree`` / ``uncertain``) and an optional ``note``.

Engine-agnostic and stdlib-only: it takes the engine's outcomes and the floor
acceleration as plain data, so it works for ``physics_shake`` and ``physics_mujoco``.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any, Callable, Dict, Iterable, List, Mapping, Optional, Sequence, Tuple

from safetwin_sim.engines.physics_shake import FLOOR_LEVEL_TOLERANCE_M, TALL_OBJECT_M
from safetwin_sim.verifier.rocking import (
    RockingResult,
    restitution,
    sample,
    simulate_rocking,
    tip_angle,
)

# Objects at least TALL_OBJECT_M (1.2 m) tall are verified; objects whose base is higher
# than FLOOR_LEVEL_TOLERANCE_M stand on something else, so the floor-rocking model does
# not apply. Both are shared with physics_shake.

MASS_SCALES = (0.8, 1.2)

LIMITATIONS = [
    "Verifier: analytic rigid rocking block (Housner 1963), uniform mass, no sliding, "
    "rocking checked separately about the width and depth base edges.",
]

TIP = "tip"
NO_TIP = "no_tip"

Outcome = str
RerunFn = Callable[[float], Mapping[str, Any]]
"""``rerun(mass_scale)`` runs the engine again with every mass multiplied by
``mass_scale`` and returns ``{objectId: outcome}`` (same forms as ``engine_outcomes``)."""


@dataclass(frozen=True)
class FloorAcceleration:
    """Horizontal floor acceleration in the room frame, sampled every ``time_step_s``.

    ``x[i]`` and ``z[i]`` are the room-x and room-z components (m/s²) at
    ``t = i · time_step_s``.
    """

    time_step_s: float
    x: Sequence[float]
    z: Sequence[float]

    def __post_init__(self) -> None:
        if self.time_step_s <= 0:
            raise ValueError("time_step_s must be positive")
        if len(self.x) != len(self.z) or not self.x:
            raise ValueError("x and z must be non-empty and of equal length")

    @classmethod
    def from_function(
        cls,
        fn: Callable[[float], float],
        duration_s: float,
        *,
        azimuth_rad: float = 0.0,
        time_step_s: float = 0.001,
    ) -> FloorAcceleration:
        """Sample a scalar acceleration ``fn(t)`` along the horizontal direction
        ``(cos azimuth, sin azimuth)`` in (x, z), azimuth measured from +x toward +z."""
        values = sample(fn, duration_s, time_step_s)
        cx, cz = math.cos(azimuth_rad), math.sin(azimuth_rad)
        return cls(time_step_s, [v * cx for v in values], [v * cz for v in values])

    def along(self, direction: Tuple[float, float]) -> List[float]:
        """Component along a horizontal unit vector ``(dx, dz)``."""
        dx, dz = direction
        return [ax * dx + az * dz for ax, az in zip(self.x, self.z)]

    def worst_case(self) -> List[float]:
        """The full horizontal magnitude, signed along the strongest sample's direction.

        Used when the engine assumes the shaking direction is unknown and applies the
        full acceleration to every object's weakest axis (``physics_shake``)."""
        i = max(range(len(self.x)), key=lambda k: self.x[k] ** 2 + self.z[k] ** 2)
        norm = math.hypot(self.x[i], self.z[i])
        if norm == 0:
            return [0.0] * len(self.x)
        return self.along((self.x[i] / norm, self.z[i] / norm))


def floor_acceleration_from_physics_shake(
    scenario: Mapping[str, Any], *, time_step_s: float = 0.001
) -> FloorAcceleration:
    """The exact ground acceleration ``physics_shake`` uses for ``scenario`` (axis +x)."""
    from safetwin_sim.engines.physics_shake import ground_motion_from_scenario

    motion = ground_motion_from_scenario(scenario)
    duration = float(scenario["durationSec"])
    return FloorAcceleration.from_function(
        motion.acceleration, duration, azimuth_rad=0.0, time_step_s=time_step_s
    )


def outcomes_from_events(
    events: Iterable[Mapping[str, Any]], object_ids: Iterable[str]
) -> Dict[str, Outcome]:
    """``{objectId: tip | no_tip}`` from engine events: ``tip`` if a ``tip`` event exists."""
    tipped = {e.get("objectId") for e in events if e.get("event") == TIP}
    return {oid: (TIP if oid in tipped else NO_TIP) for oid in object_ids}


def verify(
    objects: Iterable[Mapping[str, Any]],
    motion: FloorAcceleration,
    engine_outcomes: Mapping[str, Any],
    rerun: Optional[RerunFn] = None,
    *,
    worst_case_direction: bool = False,
    anchored_ids: Iterable[str] = (),
) -> List[Dict[str, Any]]:
    """Check engine tip outcomes; return ``verification[]`` entries (sorted by objectId).

    Args:
        objects: twin objects (``contracts/schemas/object.schema.json``). Uses
            ``id``, ``dimensionsM``, ``transform.position[1]`` (base height),
            ``transform.rotation[1]`` (yaw), ``physics.anchored`` and
            ``physics.comHeightM`` (COM height; default: half the height).
        motion: the floor acceleration the engine used.
        engine_outcomes: ``{objectId: "tip" | "no_tip" | bool}`` from the engine run.
            Only objects listed here are checked.
        rerun: optional engine re-run at a mass scale (see :data:`RerunFn`). Called at
            most twice (0.8, 1.2). Without it ``massSensitivity`` is ``not_run`` and the
            status cannot be ``agree``.
        worst_case_direction: apply the full horizontal magnitude to both base axes of
            every object (what ``physics_shake`` assumes). Default: project the motion
            onto each object's width and depth axes (``physics_mujoco``).
        anchored_ids: objects anchored by an intervention (e.g. ``anchor_assumed``), in
            addition to ``physics.anchored == "yes"``.

    Objects that are not tall, not on the floor or not listed in ``engine_outcomes`` get
    no entry (contract: one entry per checked object).
    """
    anchored_extra = set(anchored_ids)
    candidates = []
    for obj in objects:
        oid = obj.get("id")
        if oid not in engine_outcomes:
            continue
        dims = obj.get("dimensionsM") or {}
        height = _number(dims.get("height"))
        base_y = _transform(obj)[0][1]
        if height is None or height < TALL_OBJECT_M or base_y > FLOOR_LEVEL_TOLERANCE_M:
            continue
        candidates.append(obj)

    reruns: Dict[float, Dict[str, Outcome]] = {}
    if rerun is not None and candidates:
        for scale in MASS_SCALES:
            reruns[scale] = {k: _outcome(v) for k, v in rerun(scale).items()}

    entries = []
    for obj in candidates:
        oid = obj["id"]
        engine = _outcome(engine_outcomes[oid])
        anchored = (obj.get("physics") or {}).get("anchored") == "yes" or oid in anchored_extra
        if anchored:
            analytic, note = NO_TIP, "Anchoring assumed: treated as fixed to the wall."
        else:
            result = analytic_outcome(obj, motion, worst_case_direction=worst_case_direction)
            analytic, note = (TIP if result.overturned else NO_TIP), None
        sensitivity = _mass_sensitivity(oid, engine, reruns) if rerun is not None else "not_run"
        status = "agree" if engine == analytic and sensitivity == "stable" else "uncertain"
        entry: Dict[str, Any] = {
            "objectId": oid,
            "engine": engine,
            "analytic": analytic,
            "massSensitivity": sensitivity,
            "status": status,
        }
        reason = note or _note(engine, analytic, sensitivity)
        if reason:
            entry["note"] = reason
        entries.append(entry)
    return sorted(entries, key=lambda e: e["objectId"])


def analytic_outcome(
    obj: Mapping[str, Any], motion: FloorAcceleration, *, worst_case_direction: bool = False
) -> RockingResult:
    """Rocking-block result for one object: the worse of its depth and width axes."""
    dims = obj["dimensionsM"]
    height = float(dims["height"])
    # physics.comHeightM (contract v1.2) when it lies inside the object, else the
    # uniform-block centre.
    com_given = _number((obj.get("physics") or {}).get("comHeightM"))
    com = com_given if com_given is not None and 0 < com_given < height else height / 2
    yaw = _transform(obj)[1][1]
    # Local +z (depth, front) and +x (width) in room (x, z): rotation about +y by yaw.
    depth_axis = (math.sin(yaw), math.cos(yaw))
    width_axis = (math.cos(yaw), -math.sin(yaw))
    worst = motion.worst_case() if worst_case_direction else None
    results = []
    for half, axis in (
        (float(dims["depth"]) / 2, depth_axis),
        (float(dims["width"]) / 2, width_axis),
    ):
        series = worst if worst is not None else motion.along(axis)
        results.append(simulate_rocking(half, com, series, motion.time_step_s))
    return max(results, key=lambda r: (r.overturned, r.max_tilt_rad))


# --- Helpers --------------------------------------------------------------------------


def _outcome(value: Any) -> Outcome:
    if value is True or value == TIP:
        return TIP
    if value is False or value == NO_TIP:
        return NO_TIP
    raise ValueError(f"engine outcome must be 'tip', 'no_tip' or a bool, got {value!r}")


def _mass_sensitivity(oid: str, engine: Outcome, reruns: Mapping[float, Mapping[str, str]]) -> str:
    flips = [scale for scale in MASS_SCALES if reruns[scale].get(oid, engine) != engine]
    if not flips:
        return "stable"
    if len(flips) == 2:
        return "flips_both"
    return "flips_at_-20%" if flips[0] < 1 else "flips_at_+20%"


def _note(engine: Outcome, analytic: Outcome, sensitivity: str) -> Optional[str]:
    if engine != analytic:
        return (
            "The simulation and the simple rocking-block check disagree "
            f"(simulation: {engine.replace('_', ' ')}, check: {analytic.replace('_', ' ')})."
        )
    if sensitivity == "flips_at_-20%":
        return "Depends on the weight: a 20% lighter object behaved differently."
    if sensitivity == "flips_at_+20%":
        return "Depends on the weight: a 20% heavier object behaved differently."
    if sensitivity == "flips_both":
        return "Depends on the weight: the result changed at both 20% lighter and heavier."
    if sensitivity == "not_run":
        return "Weight sensitivity was not checked."
    return None


def _transform(obj: Mapping[str, Any]) -> Tuple[List[float], List[float]]:
    transform = obj.get("transform") or {}
    position = [_number(v, 0.0) for v in (transform.get("position") or (0.0, 0.0, 0.0))]
    rotation = [_number(v, 0.0) for v in (transform.get("rotation") or (0.0, 0.0, 0.0))]
    return position, rotation


def _number(value: Any, default: Optional[float] = None) -> Optional[float]:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return default
    return float(value)


__all__ = [
    "FloorAcceleration",
    "LIMITATIONS",
    "MASS_SCALES",
    "TALL_OBJECT_M",
    "analytic_outcome",
    "floor_acceleration_from_physics_shake",
    "outcomes_from_events",
    "restitution",
    "simulate_rocking",
    "tip_angle",
    "verify",
]
