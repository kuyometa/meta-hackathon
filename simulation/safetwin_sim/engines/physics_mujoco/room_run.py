"""``physics_mujoco`` earthquake run on a prepared room (issue #55, spec §7.5, §10).

Pipeline: interventions → physics prep (#54: scale, CoACD or box, inertia, room MJCF) →
settle → shake → events → verifier (#53) → ``poses.v2`` (#51, #66).

**Floor motion** (``scenario.motion``, contract v1.3 ``floorMotion``): ``synthetic_floor``
with peak floor acceleration ``peakFloorAccelG`` (g), ``frequencyHz``, ``azimuthDeg``
(from +x toward +z) and ``seed``. It drives the floor body exactly like the #52 shake
table: ``d(t) = e(t)·A·sin(2πft + φ)`` along the azimuth, ``A = peak / (2πf)²``,
``φ`` drawn from ``random.Random(seed)``, and ``e(t)`` ramping over the first
``RAMP_FRACTION`` (60%) of the run as in ``physics_shake``. ``recorded_ground`` (P1) is
not implemented here.

**Settle:** before the shake the room runs ``SETTLE_S`` with a still floor, so small
mesh/contact offsets from the scan come to rest. Times are measured from the shake start;
the "initial" pose is the settled one.

**Events** (engine_observed; detected every ``DETECT_EVERY`` steps = 4 ms). Thresholds
are reporting choices for the app, not physical constants:

* Tilt is measured relative to the settled pose (a scanned mesh may rest slightly tilted).
* ``tip``: the object's tilt reaches the larger of its two tip angles
  ``atan(half width or depth / COM height)`` (its COM passed the base edge), or it ends
  the run tilted past the smaller one (lying or leaning over). Time: first time the tilt
  reached the smaller tip angle. Objects whose base starts above the floor report
  ``fall`` instead, also when their base drops by more than ``FALL_DROP_M``.
* ``slide``: no tip, base centre moved ``SLIDE_M`` (5 cm) or more relative to the floor.
* ``wobble``: neither, but tilt above ``WOBBLE_TILT_RAD`` (0.5°) or base moved > 1 cm.
* ``collide``: two objects touch that did not touch after settling. Reported once per
  pair, on the object that had moved more, with ``targetId`` the other one. Contacts
  with a floor covering (``FLOOR_COVERING_LABELS``: rug, carpet, mat) are not events:
  landing on or brushing a rug is no hazard (#105, view B's chairs on the rug).
* ``on_bed``: like ``collide``, but the target is a bed and the object tipped or fell.
  It replaces the ``collide`` event for that pair.
* ``path_obstructed``: at the end of the run the object's floor footprint overlaps the
  approach zone of a floor-level opening (same zone as ``physics_shake``:
  ``APPROACH_DEPTH_M`` deep, the opening's width wide) that it did not overlap after
  settling. Time: the start of that final overlap.

Severities follow ``physics_shake``: tip/fall high for objects at least
``TALL_OBJECT_M`` tall, else medium; slide medium/low; wobble low; collide medium if the
object tipped or fell, else low; on_bed and path_obstructed high.

**Interventions** (counterfactual assumptions, spec §7.7): ``anchor_assumed`` welds the
object to the floor/wall body; ``move_object`` uses ``params.position`` / ``rotation``;
``lower_heavy_items`` assumes the heavy contents moved to the lowest shelves and puts the
COM at ``LOWERED_COM_FRACTION`` (40%) of the height if it was higher. That value is an
assumption for the comparison, stated in the limitations.

Deterministic: the same twin, meshes, scenario and interventions give the same result
and poses (MuJoCo is deterministic for the same model and build).
"""

from __future__ import annotations

import copy
import hashlib
import json
import math
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Mapping, Optional, Sequence, Set, Tuple

import mujoco
import numpy as np

from safetwin_sim.api import PhysicsMujocoInputError
from safetwin_sim.engines import physics_shake as ps
from safetwin_sim.engines.physics_mujoco.shake_table import TIMESTEP_S, FloorMotion, G
from safetwin_sim.layout_fix import FLOOR_COVERING_LABELS
from safetwin_sim.physics_prep import prepare_room
from safetwin_sim.physics_prep.mesh import MeshSource
from safetwin_sim.verifier import LIMITATIONS as VERIFIER_LIMITATIONS
from safetwin_sim.verifier import FloorAcceleration, verify

ENGINE_ID = "physics_mujoco"
ENGINE_VERSION = "0.1.0"

SETTLE_S = 0.3
DETECT_EVERY = 4
FPS = 60
FALLBACK_FPS = 30
POSES_BUDGET_BYTES = 2_000_000

SLIDE_M = 0.05
WOBBLE_TILT_RAD = math.radians(0.5)
WOBBLE_MOVE_M = 0.01
FALL_DROP_M = 0.1
TRACK_MOVE_M = 0.001
TRACK_TILT_RAD = math.radians(0.5)
LOWERED_COM_FRACTION = 0.4

ANCHOR = "anchor_assumed"
MOVE = "move_object"
LOWER = "lower_heavy_items"
HANDLED_INTERVENTIONS = frozenset({ANCHOR, MOVE, LOWER})
BED_LABELS = frozenset({"bed"})

LIMITATIONS: Tuple[str, ...] = (
    "Rigid bodies; masses and contents are estimates confirmed by the user.",
    "Synthetic floor-acceleration training shake; not an earthquake magnitude and not a "
    "prediction.",
    "Walls and floor are idealized; the building's own response is not modelled.",
    "Unknown anchoring is treated as not anchored.",
)
LOWER_LIMITATION = (
    "'Lower heavy items' assumes the heavy contents sit on the lowest shelves: centre of "
    "mass at 40% of the height."
)
BOX_LIMITATION = "Objects without a 3D mesh are simulated as boxes of their size."


@dataclass
class RoomRun:
    """Engine output before it is shaped into a ``ModuleRunResult``."""

    events: List[Dict[str, Any]]
    outcomes: Dict[str, str]
    poses: Dict[str, Any]
    wall_time_s: float
    warnings: List[str] = field(default_factory=list)
    box_fallback: bool = False


# --- Public entry ------------------------------------------------------------------------


def run_physics_mujoco(
    room_session: Mapping[str, Any],
    scenario: Mapping[str, Any],
    interventions: Sequence[Mapping[str, Any]] = (),
    *,
    module_id: str = "earthquake",
    meshes: Optional[Mapping[str, MeshSource]] = None,
    cache_dir: Optional[Path] = None,
    mass_sensitivity: bool = True,
    coacd_budget_s: Optional[float] = None,
) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    """Run the earthquake module on MuJoCo. Returns ``(ModuleRunResult, poses.v2)``.

    ``meshes`` maps object ids to their normalized GLB (bytes or path); objects without
    one are boxes. ``cache_dir`` holds the CoACD hull cache (#54).
    ``mass_sensitivity`` runs the verifier's ±20% mass re-runs (3 runs in total).
    ``coacd_budget_s`` is the CoACD time budget per mesh (``None``: ``BUDGET_S``, 20 s).
    """
    interventions = [dict(i) for i in interventions]
    motion, duration = floor_motion(scenario)
    twin, anchored = apply_interventions(room_session, interventions)
    run_id = derive_run_id(module_id, room_session, scenario, interventions, meshes)

    started = time.perf_counter()
    main = simulate_room(
        twin,
        motion,
        duration,
        meshes=meshes,
        anchored=anchored,
        cache_dir=cache_dir,
        export_poses=True,
        run_id=run_id,
        coacd_budget_s=coacd_budget_s,
    )

    rerun = None
    if mass_sensitivity:

        def rerun(scale: float) -> Dict[str, str]:
            heavier = _scaled_masses(twin, scale)
            return simulate_room(
                heavier,
                motion,
                duration,
                meshes=meshes,
                anchored=anchored,
                cache_dir=cache_dir,
                export_poses=False,
                coacd_budget_s=coacd_budget_s,
            ).outcomes

    acceleration = FloorAcceleration.from_function(
        motion.acceleration, duration, azimuth_rad=_azimuth(scenario), time_step_s=TIMESTEP_S
    )
    verification = verify(
        twin.get("objects", []), acceleration, main.outcomes, rerun, anchored_ids=anchored
    )
    wall = time.perf_counter() - started

    kinds = {i["type"] for i in interventions}
    limitations = list(LIMITATIONS) + list(VERIFIER_LIMITATIONS)
    if LOWER in kinds:
        limitations.append(LOWER_LIMITATION)
    if main.box_fallback:
        limitations.append(BOX_LIMITATION)
    unmodelled = sorted(kinds - HANDLED_INTERVENTIONS)
    if unmodelled:
        limitations.append(
            f"Interventions not modelled by this engine version: {', '.join(unmodelled)}."
        )

    blocked = sorted({e["targetId"] for e in main.events if e["event"] == "path_obstructed"})
    session_id = room_session.get("sessionId")
    result = {
        "runId": run_id,
        "moduleId": module_id,
        "engine": ENGINE_ID,
        "source": "engine",
        "scenario": {"id": str(scenario.get("id", "")), "seed": int(motion.seed)},
        "interventions": interventions,
        "events": main.events,
        "findings": [],
        "verification": verification,
        "playback": {
            "keyframesUrl": f"runs/{run_id}.poses.json",
            "format": "poses.v2",
            "fps": main.poses["fps"],
            "meshesUrl": f"rooms/{session_id}/assets" if session_id else None,
        },
        "summary": {
            "eventCount": len(main.events),
            "findingCount": 0,
            "blockedRoutes": blocked,
            "limitations": limitations,
        },
    }
    main.poses["runId"] = run_id
    main.wall_time_s = wall
    return result, main.poses


# --- Inputs ------------------------------------------------------------------------------


def floor_motion(scenario: Mapping[str, Any]) -> Tuple[FloorMotion, float]:
    """The seeded floor drive and duration (s) for ``scenario.motion``."""
    motion = scenario.get("motion")
    if not isinstance(motion, Mapping):
        raise PhysicsMujocoInputError("scenario.motion is required for physics_mujoco")
    if motion.get("type") != "synthetic_floor":
        raise PhysicsMujocoInputError(
            f"scenario.motion.type {motion.get('type')!r} is not supported (synthetic_floor)"
        )
    duration = _positive(scenario.get("durationSec"), "scenario.durationSec")
    peak = _positive(motion.get("peakFloorAccelG"), "motion.peakFloorAccelG") * G
    freq = _positive(motion.get("frequencyHz"), "motion.frequencyHz")
    seed = motion.get("seed")
    if isinstance(seed, bool) or not isinstance(seed, int) or seed < 0:
        raise PhysicsMujocoInputError("motion.seed must be a non-negative integer")
    azimuth = _azimuth(scenario)
    return (
        FloorMotion(
            amplitude_m=peak / (2 * math.pi * freq) ** 2,
            frequency_hz=freq,
            seed=seed,
            ramp_s=ps.RAMP_FRACTION * duration,
            axis=(math.cos(azimuth), math.sin(azimuth)),
        ),
        duration,
    )


def _azimuth(scenario: Mapping[str, Any]) -> float:
    value = (scenario.get("motion") or {}).get("azimuthDeg", 0.0)
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise PhysicsMujocoInputError("motion.azimuthDeg must be a number")
    return math.radians(float(value))


def apply_interventions(
    room_session: Mapping[str, Any], interventions: Sequence[Mapping[str, Any]]
) -> Tuple[Dict[str, Any], Set[str]]:
    """The twin with ``move_object`` / ``lower_heavy_items`` applied, and anchored ids."""
    twin = copy.deepcopy(dict(room_session))
    by_id = {str(o["id"]): o for o in twin.get("objects", [])}
    anchored: Set[str] = set()
    for item in interventions:
        oid = item.get("objectId")
        obj = by_id.get(str(oid)) if oid is not None else None
        kind = item.get("type")
        if kind == ANCHOR and obj is not None:
            anchored.add(str(oid))
        elif kind == MOVE and obj is not None:
            params = item.get("params") or {}
            transform = obj.setdefault("transform", {})
            for key in ("position", "rotation"):
                if params.get(key) is not None:
                    transform[key] = [float(v) for v in params[key]]
        elif kind == LOWER:
            targets = [obj] if obj is not None else list(by_id.values())
            for target in targets:
                height = float(target["dimensionsM"]["height"])
                physics = target.setdefault("physics", {})
                current = physics.get("comHeightM")
                current = float(current) if isinstance(current, (int, float)) else height / 2
                physics["comHeightM"] = round(min(current, LOWERED_COM_FRACTION * height), 4)
    for obj in by_id.values():
        if (obj.get("attributes") or {}).get("mount") == "wall":
            anchored.add(str(obj["id"]))  # wall-mounted items are fixed (#78)
    return twin, anchored


def derive_run_id(
    module_id: str,
    room_session: Mapping[str, Any],
    scenario: Mapping[str, Any],
    interventions: Sequence[Mapping[str, Any]],
    meshes: Optional[Mapping[str, MeshSource]] = None,
) -> str:
    mesh_digests = {
        k: hashlib.sha256(v if isinstance(v, bytes) else Path(v).read_bytes()).hexdigest()[:16]
        for k, v in sorted((meshes or {}).items())
    }
    payload = json.dumps(
        {
            "engine": f"{ENGINE_ID}@{ENGINE_VERSION}",
            "module": module_id,
            "objects": room_session.get("objects", []),
            "openings": room_session.get("openings", []),
            "room": room_session.get("room"),
            "scenario": scenario,
            "interventions": list(interventions),
            "meshes": mesh_digests,
        },
        sort_keys=True,
        separators=(",", ":"),
        default=str,
    )
    return f"run_{module_id}_mj_{hashlib.sha256(payload.encode()).hexdigest()[:12]}"


# --- Simulation --------------------------------------------------------------------------


@dataclass
class _Body:
    object_id: str
    body_id: int
    label: str
    size: Tuple[float, float, float]
    com_height: float
    elevated: bool
    tall: bool
    anchored: bool
    alpha_min: float = 0.0
    alpha_max: float = 0.0


def simulate_room(
    twin: Mapping[str, Any],
    motion: FloorMotion,
    duration: float,
    *,
    meshes: Optional[Mapping[str, MeshSource]] = None,
    anchored: Set[str] = frozenset(),
    cache_dir: Optional[Path] = None,
    export_poses: bool = True,
    run_id: str = "run_unsaved",
    coacd_budget_s: Optional[float] = None,
) -> RoomRun:
    """Settle, shake and record one room. Events and (optionally) ``poses.v2``."""
    budget = {} if coacd_budget_s is None else {"budget_s": coacd_budget_s}
    prepared = prepare_room(twin, meshes, anchored_ids=anchored, cache_dir=cache_dir, **budget)
    model = mujoco.MjModel.from_xml_string(prepared["mjcf"])
    data = mujoco.MjData(model)
    jx, jz = model.joint("floor_x"), model.joint("floor_z")
    qx, qz = int(jx.qposadr[0]), int(jz.qposadr[0])
    vx, vz = int(jx.dofadr[0]), int(jz.dofadr[0])
    ax, az = motion.axis

    objects = {str(o["id"]): o for o in twin.get("objects", [])}
    bodies: List[_Body] = []
    for prep in prepared["objects"]:
        obj = objects[prep.object_id]
        w, h, d = prep.dimensions
        com_h = float(prep.inertial.com[1])
        body = _Body(
            object_id=prep.object_id,
            body_id=model.body(prep.object_id).id,
            label=str(obj.get("label", "")),
            size=(w, h, d),
            com_height=com_h,
            elevated=prep.position[1] > ps.FLOOR_LEVEL_TOLERANCE_M,
            tall=h >= ps.TALL_OBJECT_M,
            anchored=prep.anchored,
        )
        com_h = max(com_h, 1e-6)
        alphas = (math.atan2(w / 2, com_h), math.atan2(d / 2, com_h))
        body.alpha_min, body.alpha_max = min(alphas), max(alphas)
        bodies.append(body)
    by_body = {b.body_id: b for b in bodies}
    free = [b for b in bodies if not b.anchored]

    def drive(t: float) -> None:
        if t < 0:
            dd = vv = 0.0
        else:
            dd, vv = motion.displacement(t), motion.velocity(t)
        data.qpos[qx], data.qpos[qz] = ax * dd, az * dd
        data.qvel[vx], data.qvel[vz] = ax * vv, az * vv

    started = time.perf_counter()
    drive(-1.0)
    mujoco.mj_forward(model, data)
    for _ in range(int(round(SETTLE_S / TIMESTEP_S))):
        drive(-1.0)
        mujoco.mj_step(model, data)

    ids = [b.body_id for b in free]
    p0 = np.array([data.xpos[i] for i in ids]) if ids else np.zeros((0, 3))
    up0 = {b.object_id: _up(data, b.body_id) for b in free}
    zones = ps._route_zones(twin)
    initial_contacts = _contact_pairs(model, data, by_body)
    initial_zone = {
        (b.object_id, oid)
        for b in free
        for oid, z in zones
        if _footprint(data, b, qx, qz).overlaps(z)
    }

    steps = int(round(duration / TIMESTEP_S))
    frame_count = int(round(duration * FPS)) + 1
    frame_steps = {int(round(i * (1.0 / FPS) / TIMESTEP_S)): i for i in range(frame_count)}
    floor_frames: List[List[float]] = []
    pose_frames: List[np.ndarray] = []
    quat_frames: List[np.ndarray] = []

    first: Dict[Tuple[str, str], float] = {}
    max_tilt = {b.object_id: 0.0 for b in free}
    contact_first: Dict[Tuple[str, str], Tuple[float, str]] = {}
    zone_since: Dict[Tuple[str, str], Optional[float]] = {}

    for i in range(steps + 1):
        t = i * TIMESTEP_S
        if export_poses and i in frame_steps:
            floor = np.array([data.qpos[qx], 0.0, data.qpos[qz]])
            floor_frames.append([float(floor[0]), 0.0, float(floor[2])])
            pose_frames.append(np.array([data.xpos[b.body_id] - floor for b in bodies]))
            quat_frames.append(np.array([data.xquat[b.body_id] for b in bodies]))
        if i % DETECT_EVERY == 0 or i == steps:
            floor = np.array([data.qpos[qx], 0.0, data.qpos[qz]])
            for k, b in enumerate(free):
                pos = data.xpos[b.body_id] - floor
                # The floor is at rest while settling, so p0 is already floor-relative.
                move = float(np.hypot(pos[0] - p0[k][0], pos[2] - p0[k][2]))
                drop = float(p0[k][1] - pos[1])
                tilt = _tilt(_up(data, b.body_id), up0[b.object_id])
                max_tilt[b.object_id] = max(max_tilt[b.object_id], tilt)
                _first(first, b.object_id, "tilt_min", tilt >= b.alpha_min, t)
                _first(first, b.object_id, "tilt_max", tilt >= b.alpha_max, t)
                _first(first, b.object_id, "slide", move >= SLIDE_M, t)
                _first(
                    first,
                    b.object_id,
                    "wobble",
                    tilt >= WOBBLE_TILT_RAD or move >= WOBBLE_MOVE_M,
                    t,
                )
                _first(first, b.object_id, "drop", drop >= FALL_DROP_M, t)
                for oid, zone in zones:
                    key = (b.object_id, oid)
                    if key in initial_zone:
                        continue
                    inside = _footprint(data, b, qx, qz).overlaps(zone)
                    if inside and zone_since.get(key) is None:
                        zone_since[key] = t
                    elif not inside:
                        zone_since[key] = None
            for pair in _contact_pairs(model, data, by_body) - initial_contacts:
                if pair not in contact_first:
                    contact_first[pair] = (t, "")
        if i == steps:
            break
        drive(t)
        mujoco.mj_step(model, data)
    wall = time.perf_counter() - started

    final_tilt = {b.object_id: _tilt(_up(data, b.body_id), up0[b.object_id]) for b in free}
    events: List[Dict[str, Any]] = []
    outcome: Dict[str, str] = {}
    toppled: Set[str] = set()
    moved: Dict[str, float] = {}
    for b in free:
        oid = b.object_id
        tipped = (oid, "tilt_max") in first or final_tilt[oid] >= b.alpha_min
        fell = b.elevated and (tipped or (oid, "drop") in first)
        moved[oid] = max_tilt[oid]
        if fell or tipped:
            toppled.add(oid)
            t_ev = first.get((oid, "tilt_min"), first.get((oid, "drop"), 0.0))
            events.append(
                _event(oid, "fall" if fell else "tip", t_ev, "high" if b.tall else "medium")
            )
        elif (oid, "slide") in first:
            events.append(
                _event(oid, "slide", first[(oid, "slide")], "medium" if b.tall else "low")
            )
        elif (oid, "wobble") in first:
            events.append(_event(oid, "wobble", first[(oid, "wobble")], "low"))
        outcome[oid] = "tip" if (tipped and not fell) else "no_tip"

    for b in bodies:
        if b.anchored:
            outcome[b.object_id] = "no_tip"  # welded: listed for the verifier's note
    labels = {b.object_id: b.label for b in bodies}
    for (a, c), (t, _) in sorted(contact_first.items(), key=lambda kv: (kv[1][0], kv[0])):
        if labels.get(a) in FLOOR_COVERING_LABELS or labels.get(c) in FLOOR_COVERING_LABELS:
            continue
        mover, other = _mover(a, c, toppled, moved)
        if mover is None:
            continue
        if labels.get(other) in BED_LABELS and mover in toppled:
            ev = _event(mover, "on_bed", t, "high")
        else:
            ev = _event(mover, "collide", t, "medium" if mover in toppled else "low")
        ev["targetId"] = other
        events.append(ev)
    for (oid, opening), since in sorted(zone_since.items()):
        if since is not None:
            ev = _event(oid, "path_obstructed", since, "high")
            ev["targetId"] = opening
            events.append(ev)
    events.sort(key=lambda e: (e["timeSec"], e["objectId"], e["event"], e.get("targetId", "")))

    poses: Dict[str, Any] = {}
    if export_poses:
        poses = _poses(run_id, bodies, floor_frames, pose_frames, quat_frames, events)
    return RoomRun(
        events=events,
        outcomes=outcome,
        poses=poses,
        wall_time_s=wall,
        warnings=list(prepared["warnings"]),
        box_fallback=any(p.collision.method == "box" for p in prepared["objects"]),
    )


# --- Helpers -----------------------------------------------------------------------------


def _first(store: Dict, oid: str, key: str, condition: bool, t: float) -> None:
    if condition and (oid, key) not in store:
        store[(oid, key)] = round(t, 3)


def _up(data, body_id: int) -> np.ndarray:
    """The body's local +y axis in the room frame."""
    return np.array(data.xmat[body_id]).reshape(3, 3)[:, 1]


def _tilt(up: np.ndarray, up_settled: np.ndarray) -> float:
    """Tilt relative to the settled pose: a scanned mesh may rest slightly tilted, and
    that resting tilt is not motion."""
    return math.acos(max(-1.0, min(1.0, float(np.dot(up, up_settled)))))


def _contact_pairs(model, data, by_body: Mapping[int, _Body]) -> Set[Tuple[str, str]]:
    pairs = set()
    for k in range(data.ncon):
        con = data.contact[k]
        b1 = by_body.get(int(model.geom_bodyid[con.geom1]))
        b2 = by_body.get(int(model.geom_bodyid[con.geom2]))
        if b1 is None or b2 is None or b1 is b2:
            continue
        pairs.add(tuple(sorted((b1.object_id, b2.object_id))))
    return pairs


def _footprint(data, body: _Body, qx: int, qz: int) -> ps._Rect:
    """Floor AABB (x, z) of the object's box, relative to the moving floor."""
    w, h, d = body.size
    rot = np.array(data.xmat[body.body_id]).reshape(3, 3)
    base = np.array(data.xpos[body.body_id])
    corners = np.array(
        [[sx * w / 2, sy * h, sz * d / 2] for sx in (-1, 1) for sy in (0, 1) for sz in (-1, 1)]
    )
    world = corners @ rot.T + base
    floor_x, floor_z = float(data.qpos[qx]), float(data.qpos[qz])
    xs, zs = world[:, 0] - floor_x, world[:, 2] - floor_z
    return ps._Rect(float(xs.min()), float(xs.max()), float(zs.min()), float(zs.max()))


def _mover(a: str, b: str, toppled: Set[str], moved: Mapping[str, float]):
    candidates = [o for o in (a, b) if o in moved]
    if not candidates:
        return None, None
    mover = max(candidates, key=lambda o: (o in toppled, moved.get(o, 0.0), o))
    return mover, (b if mover == a else a)


def _event(object_id: str, kind: str, t: float, severity: str) -> Dict[str, Any]:
    return {
        "objectId": object_id,
        "event": kind,
        "timeSec": round(float(t), 3),
        "severity": severity,
        "evidence": "engine_observed",
    }


def _scaled_masses(twin: Mapping[str, Any], scale: float) -> Dict[str, Any]:
    out = copy.deepcopy(dict(twin))
    for obj in out.get("objects", []):
        physics = obj.get("physics") or {}
        if isinstance(physics.get("massKg"), (int, float)):
            physics["massKg"] = physics["massKg"] * scale
    return out


def _poses(run_id, bodies, floor_frames, pose_frames, quat_frames, events) -> Dict[str, Any]:
    positions = np.array(pose_frames)  # frames × bodies × 3
    quats = np.array(quat_frames)  # frames × bodies × 4 (wxyz)
    tracks = []
    for k, b in enumerate(bodies):
        p = positions[:, k, :]
        q = quats[:, k, :]
        moved = float(np.abs(p - p[0]).max()) > TRACK_MOVE_M
        dots = np.clip(np.abs((q * q[0]).sum(axis=1)), -1.0, 1.0)
        turned = float((2 * np.arccos(dots)).max()) > TRACK_TILT_RAD
        if not (moved or turned):
            continue
        xyzw = q[:, [1, 2, 3, 0]]
        tracks.append(
            {
                "objectId": b.object_id,
                "positions": [_mm(v) for v in p.reshape(-1)],
                "quaternions": [_q(v) for v in xyzw.reshape(-1)],
            }
        )
    markers = []
    for e in events:
        m = {k: e[k] for k in ("timeSec", "objectId", "event", "severity")}
        if "targetId" in e:
            m["targetId"] = e["targetId"]
        markers.append(m)
    fps = FPS
    doc = _poses_doc(run_id, fps, floor_frames, tracks, markers)
    if len(json.dumps(doc, separators=(",", ":"))) > POSES_BUDGET_BYTES:
        step = FPS // FALLBACK_FPS
        doc = _poses_doc(
            run_id,
            FALLBACK_FPS,
            floor_frames[::step],
            [
                {
                    "objectId": t["objectId"],
                    "positions": _every(t["positions"], 3, step),
                    "quaternions": _every(t["quaternions"], 4, step),
                }
                for t in tracks
            ],
            markers,
        )
    return doc


def _poses_doc(run_id, fps, floor_frames, tracks, markers) -> Dict[str, Any]:
    n = len(floor_frames)
    return {
        "version": "poses.v2",
        "runId": run_id,
        "engine": ENGINE_ID,
        "fps": fps,
        "frameCount": n,
        "durationSec": round((n - 1) / fps, 6),
        "frame": {
            "units": "m",
            "up": "+y",
            "origin": "room floor centre",
            "quaternion": "xyzw",
            "objectOrigin": "base-footprint centre",
        },
        "floor": {"positions": [_mm(v) for f in floor_frames for v in f]},
        "tracks": tracks,
        "markers": markers,
    }


def _every(values: Sequence[float], width: int, step: int) -> List[float]:
    rows = [values[i : i + width] for i in range(0, len(values), width)]
    return [v for row in rows[::step] for v in row]


def _mm(value: float) -> float:
    out = round(float(value), 3)
    return 0.0 if out == 0 else out


def _q(value: float) -> float:
    out = round(float(value), 4)
    return 0.0 if out == 0 else out


def _positive(value: Any, name: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or value <= 0:
        raise PhysicsMujocoInputError(f"{name} must be a positive number")
    return float(value)
