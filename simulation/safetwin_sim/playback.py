"""Playback keyframes for the app (``contracts/scene/``, version ``scene.v1``).

Turns a room twin and a physics_shake ``ModuleRunResult`` into the scene document that
goes into ``ModuleRunResult.playback.scene``. All motion is precomputed here; the app
only interpolates (linear position, slerp rotation) and shakes the room group with
``groundShake``.

Motion model per event (simplified, for awareness; see simulation/README.md):

* ``tip``: rigid rotation about the object's front-bottom edge (local +z side) from 0
  to π/2. The angle follows ``θ(s) = π/2 · s²`` (gravity-like ease-in) over the landing
  time ``sqrt(2·h_cg/g)``, the same estimate the engine uses for ``path_obstructed``.
  The object ends lying face-down in front of where it stood.
* ``fall`` (base above the floor): the same rotation, while the base drops to the
  floor and moves forward by the base height, using the same ``s²`` profile and duration.
* ``slide``: translation of ``SLIDE_OFFSET_M`` toward local +z over ``SLIDE_DURATION_S``.
  These are **visual placeholders**, not computed slide distances.
* ``wobble``: rocking about the front or back bottom edge,
  ``θ(t) = WOBBLE_AMPLITUDE_RAD · sin(π s) · sin(2πf t)`` for ``WOBBLE_CYCLES`` shake
  cycles. It starts and ends at rest. The amplitude is a visual assumption.

Units: meters, seconds, radians. Quaternions are ``[x, y, z, w]``. Positions are base-
footprint centres in the room frame (contracts/README.md), relative to the shaking room.
"""

from __future__ import annotations

import math
from typing import Any, Dict, List, Mapping, Sequence, Tuple

from safetwin_sim.engines import physics_shake as ps

SCENE_VERSION = "scene.v1"
KEYFRAME_RATE_HZ = 30
SHAKE_AXIS = (1.0, 0.0, 0.0)
"""One global horizontal shake axis for P0 (leader decision on #9)."""

WOBBLE_AMPLITUDE_RAD = 0.05
"""Visual rocking amplitude (≈ 3°). Assumption, not computed."""
WOBBLE_CYCLES = 2
SLIDE_OFFSET_M = 0.1
"""Visual slide distance. Placeholder, not computed by v0."""
SLIDE_DURATION_S = 0.5
DECIMALS = 4

Quat = Tuple[float, float, float, float]
Vec3 = Tuple[float, float, float]


def build_scene(
    room_session: Mapping[str, Any],
    scenario: Mapping[str, Any],
    run_result: Mapping[str, Any],
) -> Dict[str, Any]:
    """Return the ``scene.v1`` playback document for one physics_shake run.

    ``run_result`` must come from ``run_physics_shake`` on the same room, scenario and
    interventions, so ``move_object`` positions should already be in ``room_session``
    or listed in ``run_result["interventions"]``.
    """
    motion = ps.ground_motion_from_scenario(scenario)
    duration = float(scenario["durationSec"])
    interventions = run_result.get("interventions", [])
    objects = {str(o.get("id")): o for o in room_session.get("objects", [])}

    landing: Dict[str, float] = {
        e["objectId"]: e["timeSec"] for e in run_result["events"] if e["event"] == "path_obstructed"
    }
    tracks: List[Dict[str, Any]] = []
    for event in run_result["events"]:
        kind = event["event"]
        if kind == "path_obstructed":
            continue
        obj = objects.get(event["objectId"])
        if obj is None:
            raise ps.PhysicsShakeInputError(f"event for unknown object {event['objectId']!r}")
        pose = _pose_of(obj, interventions)
        t0 = float(event["timeSec"])
        if kind in ("tip", "fall"):
            t1 = landing.get(event["objectId"], _landing_time(t0, pose))
            keyframes = _sample(t0, t1, lambda s, p=pose, k=kind: _tip_pose(p, s, k == "fall"))
        elif kind == "slide":
            t1 = min(duration, t0 + SLIDE_DURATION_S)
            keyframes = _sample(t0, t1, lambda s, p=pose: _slide_pose(p, s))
        elif kind == "wobble":
            t1 = min(duration, t0 + WOBBLE_CYCLES / motion.frequency_hz)
            keyframes = _sample(
                t0, t1, lambda s, p=pose, a=t0, b=t1: _wobble_pose(p, s, a + s * (b - a), motion)
            )
        else:  # pragma: no cover - eventType enum is closed
            continue
        tracks.append({"objectId": event["objectId"], "event": kind, "keyframes": keyframes})

    markers = []
    for event in run_result["events"]:
        marker = {k: event[k] for k in ("objectId", "event", "timeSec", "severity")}
        if "targetId" in event:
            marker["targetId"] = event["targetId"]
        markers.append(marker)

    return {
        "version": SCENE_VERSION,
        "runId": run_result["runId"],
        "durationSec": duration,
        "keyframeRateHz": KEYFRAME_RATE_HZ,
        "groundShake": {
            "type": "synthetic_sine",
            "axis": list(SHAKE_AXIS),
            "amplitudeM": motion.amplitude_m,
            "frequencyHz": motion.frequency_hz,
            "phaseRad": round(motion.phase_rad, 6),
            "rampSec": round(motion.ramp_s, 6),
            "seed": motion.seed,
        },
        "tracks": tracks,
        "markers": markers,
    }


# --- Poses ----------------------------------------------------------------------------


class _Pose:
    def __init__(self, obj_id: str, position: Vec3, rotation: Vec3, dims: Mapping[str, float]):
        self.object_id = obj_id
        self.position = position
        self.q0 = quat_from_euler_xyz(rotation)
        self.height = float(dims["height"])
        self.depth = float(dims["depth"])

    @property
    def base_y(self) -> float:
        return self.position[1]


def _pose_of(obj: Mapping[str, Any], interventions: Sequence[Mapping[str, Any]]) -> _Pose:
    transform = obj.get("transform") or {}
    position = tuple(transform.get("position", (0, 0, 0)))
    rotation = tuple(transform.get("rotation", (0, 0, 0)))
    for item in interventions:
        if item.get("objectId") == obj.get("id") and item.get("type") == ps.MOVE_INTERVENTION:
            params = item.get("params") or {}
            position = tuple(params.get("position", position))
            rotation = tuple(params.get("rotation", rotation))
    return _Pose(str(obj.get("id")), position, rotation, obj["dimensionsM"])  # type: ignore[arg-type]


def _landing_time(t0: float, pose: _Pose) -> float:
    return round(t0 + math.sqrt(2 * (pose.base_y + pose.height / 2) / ps.G), 2)


def _rocked(pose: _Pose, theta: float, pivot_z: float, extra: Vec3 = (0.0, 0.0, 0.0)):
    """Pose after rotating by ``theta`` about local x through (0, 0, pivot_z) at the base."""
    # Base centre relative to pivot is (0, 0, -pivot_z); R_x(θ)(x, y, z) =
    # (x, y cosθ − z sinθ, y sinθ + z cosθ). Positive θ moves the top toward +z.
    local = (
        0.0 + extra[0],
        pivot_z * math.sin(theta) + extra[1],
        pivot_z - pivot_z * math.cos(theta) + extra[2],
    )
    offset = quat_rotate(pose.q0, local)
    position = tuple(p + o for p, o in zip(pose.position, offset))
    rotation = quat_mul(pose.q0, quat_axis_angle((1.0, 0.0, 0.0), theta))
    return position, rotation


def _tip_pose(pose: _Pose, s: float, falls: bool):
    ease = s * s
    extra = (0.0, -pose.base_y * ease, pose.base_y * ease) if falls else (0.0, 0.0, 0.0)
    return _rocked(pose, math.pi / 2 * ease, pose.depth / 2, extra)


def _slide_pose(pose: _Pose, s: float):
    ease = s * s * (3 - 2 * s)  # smoothstep
    offset = quat_rotate(pose.q0, (0.0, 0.0, SLIDE_OFFSET_M * ease))
    return tuple(p + o for p, o in zip(pose.position, offset)), pose.q0


def _wobble_pose(pose: _Pose, s: float, t: float, motion: ps.GroundMotion):
    theta = (
        WOBBLE_AMPLITUDE_RAD
        * math.sin(math.pi * s)
        * math.sin(2 * math.pi * motion.frequency_hz * t)
    )
    pivot = pose.depth / 2 if theta >= 0 else -pose.depth / 2
    return _rocked(pose, theta, pivot)


def _sample(t0: float, t1: float, pose_at) -> List[Dict[str, Any]]:
    """Keyframes from t0 to t1 at ≤ KEYFRAME_RATE_HZ, always including both ends."""
    span = max(t1 - t0, 0.0)
    count = max(1, math.floor(span * KEYFRAME_RATE_HZ + 1e-9))
    frames = []
    for i in range(count + 1):
        s = i / count
        position, quaternion = pose_at(s)
        frames.append(
            {
                "t": round(t0 + s * span, DECIMALS),
                "position": [_r(v) for v in position],
                "quaternion": [_r(v) for v in quaternion],
            }
        )
    return frames


def _r(value: float) -> float:
    out = round(value, DECIMALS)
    return 0.0 if out == 0 else out  # no -0.0 in fixtures


# --- Quaternion helpers ([x, y, z, w]) ------------------------------------------------


def quat_axis_angle(axis: Vec3, angle: float) -> Quat:
    h = angle / 2
    s = math.sin(h)
    return (axis[0] * s, axis[1] * s, axis[2] * s, math.cos(h))


def quat_mul(a: Quat, b: Quat) -> Quat:
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return (
        aw * bx + ax * bw + ay * bz - az * by,
        aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw,
        aw * bw - ax * bx - ay * by - az * bz,
    )


def quat_from_euler_xyz(rotation: Sequence[float]) -> Quat:
    """Intrinsic XYZ Euler (three.js default order 'XYZ') to a quaternion."""
    qx = quat_axis_angle((1.0, 0.0, 0.0), rotation[0])
    qy = quat_axis_angle((0.0, 1.0, 0.0), rotation[1])
    qz = quat_axis_angle((0.0, 0.0, 1.0), rotation[2])
    return quat_mul(quat_mul(qx, qy), qz)


def quat_rotate(q: Quat, v: Vec3) -> Vec3:
    x, y, z, w = q
    vq = quat_mul(quat_mul(q, (v[0], v[1], v[2], 0.0)), (-x, -y, -z, w))
    return (vq[0], vq[1], vq[2])


__all__ = ["SCENE_VERSION", "build_scene"]
