"""physics_shake v0: a deterministic, seeded, room-scale shake engine.

The engine never calls AI and never reads keys. It turns a confirmed room twin and a
synthetic training shake into a ``ModuleRunResult`` dict (spec §7.5).

Model (spec §10, issue #17). Every number below is an assumption for prevention
awareness, not a structural or seismic assessment:

* Ground motion is the synthetic signal ``x(t) = e(t) · A · sin(2πft + φ)`` along one
  horizontal axis. The phase ``φ`` is drawn from ``random.Random(seed)``, so the
  same seed gives the same run. ``e(t)`` ramps linearly from 0 to 1 over the first
  ``RAMP_FRACTION`` of the duration, so events happen during the run and not all in
  the first cycle. The ground acceleration used for the checks is
  ``a(t) = e(t) · A · (2πf)² · sin(2πft + φ)``; the ramp's derivative terms are
  neglected (they are below 1 % of the peak for the presets).
* Each object is a rigid, uniform block resting on a level base. The shake is
  checked along the object's **depth** axis (its least stable direction, worst case),
  and a tipping object goes toward its **front** (local +z, contracts/README).
* Quasi-static rigid-block thresholds:
  * tip   if ``|a| > g · depth / height``  (overturning about the base edge)
  * slide if ``|a| > μ · g``  (Coulomb friction)
  * wobble if ``|a| > WOBBLE_FRACTION · g · depth / height`` and the block neither
    tips nor slides during the run.
  Whichever threshold is crossed first wins; after a tip, fall or slide the object
  produces no further motion events.
* An object whose base is above the floor (``transform.position[1] > 0``, e.g. a TV
  on a stand) that tips reports ``fall``.
* Anchored objects (``physics.anchored == "yes"`` or an ``anchor_assumed``
  intervention) and wall-mounted ones (``attributes.mount == "wall"``, #78) do not
  wobble, slide, tip or fall. ``"unknown"`` counts as
  free-standing, which is the conservative reading.
* A tipped or fallen object lands in front of itself. Its floor footprint spans the
  object's width and runs from its front face out to ``height + base height``. If
  that footprint overlaps the approach zone of a floor-level opening
  (``APPROACH_DEPTH_M`` deep, the opening's width wide, on the room side), the
  engine emits ``path_obstructed`` for that opening (``targetId``). It does this at
  the landing time ``t_tip + sqrt(2 · h_cg / g)``, the free-fall time of the
  centre of mass (a simple estimate).

Units: meters, seconds, radians, m/s². Room frame and object transform follow
``contracts/README.md`` (y up, origin at the floor centre, ``position`` = centre of
the base footprint, ``rotation`` Euler XYZ, local +z = front).
"""

from __future__ import annotations

import hashlib
import json
import math
import random
from dataclasses import dataclass
from typing import Any, Dict, Iterable, List, Mapping, Optional, Sequence, Tuple

ENGINE_ID = "physics_shake"
ENGINE_VERSION = "0.1.0"

# --- Assumptions (documented in simulation/README.md) ---------------------------------
G = 9.81
"""Standard gravity, m/s²."""

FRICTION_COEFFICIENT = 0.4
"""Assumed static friction μ between furniture and floor. Engineering ToolBox lists
0.25–0.5 for clean, dry wood on wood
(https://www.engineeringtoolbox.com/friction-coefficients-d_778.html). Real values
depend on feet, floor finish and load."""

WOBBLE_FRACTION = 0.5
"""A block "wobbles" (rocks visibly without tipping) above half its tip threshold.
This is a rule-of-thumb assumption, not a measured value."""

RAMP_FRACTION = 0.6
"""Fraction of the run over which the training shake ramps up to full amplitude."""

APPROACH_DEPTH_M = 1.0
"""Depth of the clear zone in front of an opening that counts as its route."""

FLOOR_LEVEL_TOLERANCE_M = 0.05
"""An opening or object base below this height counts as on the floor."""

TIME_STEP_S = 0.01
"""Sampling step for threshold crossings. Event times are reported to 0.01 s."""

TALL_OBJECT_M = 1.2
"""Tipping or sliding objects at least this tall are reported with higher severity."""

LIMITATIONS: Tuple[str, ...] = (
    "Simplified model for prevention awareness.",
    "Synthetic training shake; does not represent a real earthquake magnitude.",
    "Mass, friction and anchoring are assumptions where not confirmed.",
    "Objects are treated as rigid uniform blocks checked in their least stable direction.",
)

ANCHORING_INTERVENTION = "anchor_assumed"
MOVE_INTERVENTION = "move_object"


class PhysicsShakeInputError(ValueError):
    """The room or scenario cannot be simulated as given."""


@dataclass(frozen=True)
class _Block:
    object_id: str
    width: float
    height: float
    depth: float
    position: Tuple[float, float, float]
    yaw: float
    anchored: bool

    @property
    def base_y(self) -> float:
        return self.position[1]

    @property
    def elevated(self) -> bool:
        return self.base_y > FLOOR_LEVEL_TOLERANCE_M


@dataclass(frozen=True)
class _Rect:
    """Axis-aligned rectangle on the floor (x, z), in meters."""

    x0: float
    x1: float
    z0: float
    z1: float

    def overlaps(self, other: _Rect) -> bool:
        return (
            self.x0 < other.x1 and other.x0 < self.x1 and self.z0 < other.z1 and other.z0 < self.z1
        )


def run_physics_shake(
    room_session: Mapping[str, Any],
    scenario: Mapping[str, Any],
    interventions: Sequence[Mapping[str, Any]] = (),
    *,
    module_id: str = "earthquake",
    run_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Run the shake engine and return a ``ModuleRunResult`` dict (spec §7.5).

    Args:
        room_session: a room twin with ``objects`` (spec §7.1) and ``openings`` (§7.2).
            ``room.dimensionsM`` is used to find which wall each opening is on.
        scenario: ``{"id", "durationSec", "groundMotion": {"type": "synthetic_sine",
            "amplitudeM", "frequencyHz", "seed"}}``.
        interventions: counterfactual assumptions, e.g.
            ``{"type": "anchor_assumed", "objectId": "obj_01"}`` or
            ``{"type": "move_object", "objectId": "obj_01",
            "params": {"position": [x, y, z], "rotation": [0, yaw, 0]}}``.
            This engine ignores other types.
        module_id: the Safety Module this run belongs to.
        run_id: optional fixed id; by default it is derived from a hash of the inputs.

    Returns:
        A JSON-serialisable dict. The same inputs give an identical dict.
    """
    motion = _ground_motion(scenario)
    duration = _positive_number(scenario.get("durationSec"), "scenario.durationSec")
    interventions = list(interventions)
    blocks = [_block_from_object(obj, interventions) for obj in room_session.get("objects", [])]
    routes = _route_zones(room_session)

    events: List[Dict[str, Any]] = []
    for block in blocks:
        events.extend(_simulate_block(block, motion, duration, routes))
    events.sort(key=lambda e: (e["timeSec"], e["objectId"], e["event"]))

    blocked = sorted({e["targetId"] for e in events if e["event"] == "path_obstructed"})
    return {
        "runId": run_id or _derive_run_id(module_id, room_session, scenario, interventions),
        "moduleId": module_id,
        "engine": ENGINE_ID,
        "source": "engine",
        "scenario": {"id": str(scenario.get("id", "")), "seed": motion.seed},
        "interventions": [dict(i) for i in interventions],
        "events": events,
        "findings": [],
        "playback": {"keyframesUrl": None},
        "summary": {
            "eventCount": len(events),
            "findingCount": 0,
            "blockedRoutes": blocked,
            "limitations": list(LIMITATIONS),
        },
    }


# --- Ground motion --------------------------------------------------------------------


@dataclass(frozen=True)
class GroundMotion:
    amplitude_m: float
    frequency_hz: float
    seed: int
    phase_rad: float
    ramp_s: float

    @property
    def peak_acceleration(self) -> float:
        """Peak ground acceleration at full amplitude, A·(2πf)², m/s²."""
        return self.amplitude_m * (2 * math.pi * self.frequency_hz) ** 2

    def envelope(self, t: float) -> float:
        return 1.0 if self.ramp_s <= 0 else min(1.0, t / self.ramp_s)

    def displacement(self, t: float) -> float:
        """Ground displacement x(t) in meters (what the app shakes the room by)."""
        w = 2 * math.pi * self.frequency_hz
        return self.envelope(t) * self.amplitude_m * math.sin(w * t + self.phase_rad)

    def acceleration(self, t: float) -> float:
        """Ground acceleration a(t) in m/s², ramp derivative terms neglected."""
        w = 2 * math.pi * self.frequency_hz
        return -self.envelope(t) * self.peak_acceleration * math.sin(w * t + self.phase_rad)


def _ground_motion(scenario: Mapping[str, Any]) -> GroundMotion:
    gm = scenario.get("groundMotion")
    if not isinstance(gm, Mapping):
        raise PhysicsShakeInputError("scenario.groundMotion is required for physics_shake")
    if gm.get("type") != "synthetic_sine":
        raise PhysicsShakeInputError(f"unsupported groundMotion.type: {gm.get('type')!r}")
    seed = gm.get("seed")
    if not isinstance(seed, int) or isinstance(seed, bool) or seed < 0:
        raise PhysicsShakeInputError("groundMotion.seed must be a non-negative integer")
    duration = _positive_number(scenario.get("durationSec"), "scenario.durationSec")
    return GroundMotion(
        amplitude_m=_positive_number(gm.get("amplitudeM"), "groundMotion.amplitudeM"),
        frequency_hz=_positive_number(gm.get("frequencyHz"), "groundMotion.frequencyHz"),
        seed=seed,
        phase_rad=random.Random(seed).uniform(0.0, 2 * math.pi),
        ramp_s=RAMP_FRACTION * duration,
    )


def ground_motion_from_scenario(scenario: Mapping[str, Any]) -> GroundMotion:
    """Public helper so playback code can shake the room with the exact same signal."""
    return _ground_motion(scenario)


# --- Objects and routes ---------------------------------------------------------------


def _block_from_object(
    obj: Mapping[str, Any], interventions: Iterable[Mapping[str, Any]]
) -> _Block:
    object_id = str(obj.get("id"))
    dims = obj.get("dimensionsM") or {}
    transform = obj.get("transform") or {}
    position = _vec3(transform.get("position", (0.0, 0.0, 0.0)), f"{object_id}.transform.position")
    rotation = _vec3(transform.get("rotation", (0.0, 0.0, 0.0)), f"{object_id}.transform.rotation")
    # Wall-mounted items (#78) are fixed like anchored ones.
    anchored = (obj.get("physics") or {}).get("anchored") == "yes" or (
        (obj.get("attributes") or {}).get("mount") == "wall"
    )

    for item in interventions:
        if item.get("objectId") != object_id:
            continue
        if item.get("type") == ANCHORING_INTERVENTION:
            anchored = True
        elif item.get("type") == MOVE_INTERVENTION:
            params = item.get("params") or {}
            if "position" in params:
                position = _vec3(params["position"], f"{object_id} move_object position")
            if "rotation" in params:
                rotation = _vec3(params["rotation"], f"{object_id} move_object rotation")

    return _Block(
        object_id=object_id,
        width=_positive_number(dims.get("width"), f"{object_id}.dimensionsM.width"),
        height=_positive_number(dims.get("height"), f"{object_id}.dimensionsM.height"),
        depth=_positive_number(dims.get("depth"), f"{object_id}.dimensionsM.depth"),
        position=position,
        yaw=rotation[1],
        anchored=anchored,
    )


def _route_zones(room_session: Mapping[str, Any]) -> List[Tuple[str, _Rect]]:
    """Approach zones of floor-level openings, sorted by opening id."""
    room_dims = ((room_session.get("room") or {}).get("dimensionsM")) or {}
    half_w = _optional_number(room_dims.get("width"))
    half_l = _optional_number(room_dims.get("length"))
    half_w = half_w / 2 if half_w else None
    half_l = half_l / 2 if half_l else None

    zones = []
    for opening in room_session.get("openings", []):
        x, y, z = _vec3(opening.get("position"), f"{opening.get('id')}.position")
        if y > FLOOR_LEVEL_TOLERANCE_M:
            continue  # windows and other raised openings are not routes
        half = _positive_number(opening.get("widthM"), f"{opening.get('id')}.widthM") / 2
        # The opening sits on the wall it is relatively closest to.
        rx = abs(x) / half_w if half_w else abs(x)
        rz = abs(z) / half_l if half_l else abs(z)
        if rz >= rx:  # wall at z = ±l/2, room is toward -sign(z)
            inward = -1.0 if z > 0 else 1.0
            z_far = z + inward * APPROACH_DEPTH_M
            rect = _Rect(x - half, x + half, min(z, z_far), max(z, z_far))
        else:  # wall at x = ±w/2
            inward = -1.0 if x > 0 else 1.0
            x_far = x + inward * APPROACH_DEPTH_M
            rect = _Rect(min(x, x_far), max(x, x_far), z - half, z + half)
        zones.append((str(opening.get("id")), rect))
    return sorted(zones, key=lambda item: item[0])


def landing_footprint(block: _Block) -> _Rect:
    """Floor rectangle covered by a block after it tips forward (local +z)."""
    reach = block.height + block.base_y
    corners_local = [
        (-block.width / 2, block.depth / 2),
        (block.width / 2, block.depth / 2),
        (-block.width / 2, block.depth / 2 + reach),
        (block.width / 2, block.depth / 2 + reach),
    ]
    # Rotation about +y by yaw: x' = x cosθ + z sinθ, z' = -x sinθ + z cosθ.
    c, s = math.cos(block.yaw), math.sin(block.yaw)
    xs, zs = [], []
    for lx, lz in corners_local:
        xs.append(block.position[0] + lx * c + lz * s)
        zs.append(block.position[2] - lx * s + lz * c)
    return _Rect(min(xs), max(xs), min(zs), max(zs))


# --- Simulation -----------------------------------------------------------------------


def _simulate_block(
    block: _Block,
    motion: GroundMotion,
    duration: float,
    routes: Sequence[Tuple[str, _Rect]],
) -> List[Dict[str, Any]]:
    if block.anchored:
        return []

    tip_threshold = G * block.depth / block.height
    slide_threshold = FRICTION_COEFFICIENT * G
    wobble_threshold = WOBBLE_FRACTION * tip_threshold
    tall = block.height >= TALL_OBJECT_M

    wobble_time: Optional[float] = None
    steps = int(round(duration / TIME_STEP_S))
    for i in range(steps + 1):
        t = round(i * TIME_STEP_S, 2)
        a = abs(motion.acceleration(t))
        if a > tip_threshold and tip_threshold <= slide_threshold:
            return _tip_events(block, t, tall, routes)
        if a > slide_threshold:
            return [_event(block.object_id, "slide", t, "medium" if tall else "low")]
        if wobble_time is None and a > wobble_threshold:
            wobble_time = t

    if wobble_time is not None:
        return [_event(block.object_id, "wobble", wobble_time, "low")]
    return []


def _tip_events(
    block: _Block, t_tip: float, tall: bool, routes: Sequence[Tuple[str, _Rect]]
) -> List[Dict[str, Any]]:
    kind = "fall" if block.elevated else "tip"
    severity = "high" if tall else "medium"
    events = [_event(block.object_id, kind, t_tip, severity)]

    centre_height = block.base_y + block.height / 2
    t_land = round(t_tip + math.sqrt(2 * centre_height / G), 2)
    footprint = landing_footprint(block)
    for opening_id, zone in routes:
        if footprint.overlaps(zone):
            event = _event(block.object_id, "path_obstructed", t_land, "high")
            event["targetId"] = opening_id
            events.append(event)
    return events


def _event(object_id: str, kind: str, t: float, severity: str) -> Dict[str, Any]:
    return {
        "objectId": object_id,
        "event": kind,
        "timeSec": t,
        "severity": severity,
        "evidence": "engine_observed",
    }


# --- Helpers --------------------------------------------------------------------------


def _derive_run_id(
    module_id: str,
    room_session: Mapping[str, Any],
    scenario: Mapping[str, Any],
    interventions: Sequence[Mapping[str, Any]],
) -> str:
    payload = json.dumps(
        {
            "engine": f"{ENGINE_ID}@{ENGINE_VERSION}",
            "module": module_id,
            "objects": room_session.get("objects", []),
            "openings": room_session.get("openings", []),
            "room": room_session.get("room"),
            "scenario": scenario,
            "interventions": list(interventions),
        },
        sort_keys=True,
        separators=(",", ":"),
        default=str,
    )
    return f"run_{module_id}_{hashlib.sha256(payload.encode()).hexdigest()[:12]}"


def _positive_number(value: Any, name: str) -> float:
    number = _optional_number(value)
    if number is None or number <= 0 or not math.isfinite(number):
        raise PhysicsShakeInputError(f"{name} must be a positive number, got {value!r}")
    return number


def _optional_number(value: Any) -> Optional[float]:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return float(value)


def _vec3(value: Any, name: str) -> Tuple[float, float, float]:
    if not isinstance(value, (list, tuple)) or len(value) != 3:
        raise PhysicsShakeInputError(f"{name} must be [x, y, z]")
    numbers = [_optional_number(v) for v in value]
    if any(n is None or not math.isfinite(n) for n in numbers):
        raise PhysicsShakeInputError(f"{name} must contain finite numbers")
    return (numbers[0], numbers[1], numbers[2])  # type: ignore[return-value]
