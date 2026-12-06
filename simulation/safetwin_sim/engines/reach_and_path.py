"""Accessibility ``reach_and_path`` engine (issue #176, contract #175).

Rule checks for a wheelchair user on the confirmed room: nothing is simulated, so
``events`` is empty and every hazard is a ``finding`` with ``evidence: rule_check``.
Deterministic, no I/O. Units: metres.

Room frame (contracts/README.md): y up, ``position`` = base-footprint centre, ``dimensionsM``
width along local x, depth along local z, ``rotation[1]`` the yaw. Footprints are
axis-aligned rectangles turned by the yaw (exact for 0, ±π/2, π). **Obstacles** are the
floor-standing objects: not floor coverings (rug), not wall items (curtain), base at the
floor. Objects with a ``move_object`` intervention are removed: no obstacle, no findings.

Rules, in this order (thresholds: common wheelchair guidance, #175; not a building code):

1. ``door_too_narrow`` (high): a door ``widthM`` < ``DOOR_MIN_WIDTH_M`` (0.8 m). The schema
   needs an object id, so the finding is on the obstacle nearest to the door.
2. ``door_approach_space`` (medium): the clear depth into the room in front of a door, over
   the door's width, < ``APPROACH_DEPTH_M`` (1.2 m). On the first obstacle in that strip.
3. ``target_approach_blocked`` (medium): for each target (desk, bed), no free slot
   ``SLOT_WIDTH_M`` (0.76 m) wide and ``SLOT_DEPTH_M`` (1.22 m) deep along its open long
   side (of its two long sides, the one farther from the wall it faces). On the obstacle
   that fills most of the strip along that side.
4. ``no_turning_space`` (medium): no free circle of ``TURNING_DIAMETER_M`` (1.5 m) on the
   floor (grid search, ``GRID_STEP_M``). On the largest obstacle.
5. ``out_of_seated_reach`` (low): storage furniture (``STORAGE_LABELS``) taller than
   ``SEATED_REACH_M`` (1.22 m).
"""

from __future__ import annotations

import hashlib
import json
import math
from typing import Any, Dict, List, Mapping, Optional, Sequence, Tuple

from safetwin_sim.layout_fix import FLOOR_COVERING_LABELS, WALL_LABELS, _is_wall

ENGINE_ID = "reach_and_path"
DOOR_MIN_WIDTH_M = 0.8
APPROACH_DEPTH_M = 1.2
SLOT_WIDTH_M = 0.76
SLOT_DEPTH_M = 1.22
TURNING_DIAMETER_M = 1.5
SEATED_REACH_M = 1.22
GRID_STEP_M = 0.01
FLOOR_TOLERANCE_M = 0.05
TARGET_LABELS = ("desk", "bed")
STORAGE_LABELS = frozenset({"bookshelf", "cabinet", "wardrobe"})

LIMITATIONS = (
    "Rule checks on the confirmed room only; nothing is simulated.",
    "Footprints are the confirmed sizes as rectangles; legs, knee space and door swing are "
    "not modelled.",
    "Thresholds are common wheelchair guidance (about 0.8 m doors, 0.9 m paths, 1.2 m "
    "approach, 1.5 m turning circle), not a building code check.",
    "Sizes and positions are estimates confirmed by the user.",
)

Rect = Tuple[float, float, float, float]  # x0, x1, z0, z1


def run_reach_and_path(
    room_session: Mapping[str, Any],
    profile: Optional[Mapping[str, Any]] = None,
    interventions: Sequence[Mapping[str, Any]] = (),
    *,
    module_id: str = "accessibility",
) -> Dict[str, Any]:
    """Return a ``ModuleRunResult`` dict for the Accessibility rules."""
    interventions = [dict(i) for i in interventions]
    report = measure(room_session, interventions)
    findings: List[Dict[str, Any]] = []

    for door in report["doors"]:
        if door["widthM"] < DOOR_MIN_WIDTH_M and door["nearestId"]:
            findings.append(
                _finding(
                    door["nearestId"],
                    "door_too_narrow",
                    "high",
                    f"The door is {door['widthM']:.2f} m wide; a wheelchair needs about "
                    f"{DOOR_MIN_WIDTH_M:.1f} m.",
                )
            )
    for door in report["doors"]:
        if door["approachDepthM"] < APPROACH_DEPTH_M and door["approachBlockerId"]:
            findings.append(
                _finding(
                    door["approachBlockerId"],
                    "door_approach_space",
                    "medium",
                    f"Only {door['approachDepthM']:.2f} m of clear floor in front of the door "
                    f"before the {door['approachBlocker']}; a wheelchair needs about "
                    f"{APPROACH_DEPTH_M:.1f} m to come in and turn.",
                )
            )
    for target in report["targets"]:
        if target["freeSlotM"] < SLOT_WIDTH_M and target["blockerId"]:
            findings.append(
                _finding(
                    target["blockerId"],
                    "target_approach_blocked",
                    "medium",
                    f"The {target['blocker']} fills the space along the {target['label']}, so "
                    "a wheelchair can't pull up to it.",
                )
            )
    if report["turningDiameterM"] < TURNING_DIAMETER_M and report["largestId"]:
        findings.append(
            _finding(
                report["largestId"],
                "no_turning_space",
                "medium",
                f"There is no free {TURNING_DIAMETER_M:.1f} m circle on the floor for a "
                f"wheelchair to turn; the largest is {report['turningDiameterM']:.2f} m.",
            )
        )
    for obj in report["obstacles"]:
        if str(obj.get("label")) in STORAGE_LABELS and _height(obj) > SEATED_REACH_M:
            findings.append(
                _finding(
                    obj["id"],
                    "out_of_seated_reach",
                    "low",
                    f"The {_name(obj)} is {_height(obj):.2f} m tall; shelves above about "
                    "1.2 m are out of reach from a wheelchair.",
                )
            )

    return {
        "runId": _run_id(module_id, room_session, profile, interventions),
        "moduleId": module_id,
        "engine": ENGINE_ID,
        "source": "engine",
        "scenario": None,
        "interventions": interventions,
        "events": [],
        "findings": findings,
        "verification": [],
        "playback": {
            "keyframesUrl": None,
            "meshesUrl": f"rooms/{room_session.get('sessionId', '')}/assets",
        },
        "summary": {
            "eventCount": 0,
            "findingCount": len(findings),
            "blockedRoutes": [],
            "limitations": list(LIMITATIONS),
        },
    }


def measure(
    room_session: Mapping[str, Any], interventions: Sequence[Mapping[str, Any]] = ()
) -> Dict[str, Any]:
    """The geometry behind the rules: door widths and approach depths, the free slot along
    each target, the largest free turning circle. Exposed for reporting."""
    moved = {i.get("objectId") for i in interventions if i.get("type") == "move_object"}
    objects = [o for o in room_session.get("objects", []) if o.get("id") not in moved]
    obstacles = [o for o in objects if _obstacle(o)]
    dims = room_session.get("room", {}).get("dimensionsM") or {}
    half_w, half_l = float(dims.get("width", 0)) / 2, float(dims.get("length", 0)) / 2
    room: Rect = (-half_w, half_w, -half_l, half_l)
    rects = [(o, _footprint(o)) for o in obstacles]

    doors = []
    for opening in room_session.get("openings") or []:
        if opening.get("kind") != "door":
            continue
        doors.append(_door(opening, room, rects))
    targets = []
    for label in TARGET_LABELS:
        for obj, rect in rects:
            if obj.get("label") == label:
                targets.append(_target(obj, rect, room, rects))
    diameter = _largest_circle(room, [r for _, r in rects])
    largest = max(rects, key=lambda p: (_area(p[1]), p[0]["id"]), default=(None, None))[0]
    return {
        "obstacles": obstacles,
        "doors": doors,
        "targets": targets,
        "turningDiameterM": round(diameter, 4),
        "largestId": largest["id"] if largest else None,
    }


# --- Geometry -----------------------------------------------------------------------------


def _door(opening, room: Rect, rects) -> Dict[str, Any]:
    x, _, z = (float(v) for v in opening["position"])
    width = float(opening.get("widthM", 0))
    wall = _nearest_wall(x, z, room)
    plane = {"+x": room[1], "-x": room[0], "+z": room[3], "-z": room[2]}[wall]
    along = z if wall[1] == "x" else x
    lo, hi = along - width / 2, along + width / 2
    depth = (room[1] - room[0]) if wall[1] == "x" else (room[3] - room[2])  # to the far wall
    blocker = None
    for obj, (x0, x1, z0, z1) in rects:
        span = (z0, z1) if wall[1] == "x" else (x0, x1)
        if span[1] <= lo or span[0] >= hi:
            continue
        near = {"+x": plane - x1, "-x": x0 - plane, "+z": plane - z1, "-z": z0 - plane}[wall]
        if near < depth:
            depth, blocker = near, obj
    nearest = min(rects, key=lambda p: (_distance(p[1], x, z), p[0]["id"]), default=(None, None))[0]
    return {
        "id": opening.get("id"),
        "wall": wall,
        "widthM": width,
        "approachDepthM": round(depth, 4),
        "approachBlockerId": blocker["id"] if blocker else None,
        "approachBlocker": _name(blocker) if blocker else None,
        "nearestId": nearest["id"] if nearest else None,
    }


def _target(obj, rect: Rect, room: Rect, rects) -> Dict[str, Any]:
    x0, x1, z0, z1 = rect
    long_along_z = (z1 - z0) >= (x1 - x0)
    if long_along_z:  # long sides face -x / +x
        gaps = {"-x": x0 - room[0], "+x": room[1] - x1}
        side = "+x" if gaps["-x"] < gaps["+x"] else "-x"
        strip = (x1, x1 + SLOT_DEPTH_M, z0, z1) if side == "+x" else (x0 - SLOT_DEPTH_M, x0, z0, z1)
        along = (z0, z1)
    else:  # long sides face -z / +z
        gaps = {"-z": z0 - room[2], "+z": room[3] - z1}
        side = "+z" if gaps["-z"] < gaps["+z"] else "-z"
        strip = (x0, x1, z1, z1 + SLOT_DEPTH_M) if side == "+z" else (x0, x1, z0 - SLOT_DEPTH_M, z0)
        along = (x0, x1)
    inside = strip[0] >= room[0] - 1e-9 and strip[1] <= room[1] + 1e-9
    inside = inside and strip[2] >= room[2] - 1e-9 and strip[3] <= room[3] + 1e-9
    blocked: List[Tuple[float, float]] = []
    best, blocker = 0.0, None
    for other, r in rects:
        if other is obj:
            continue
        overlap = _overlap(strip, r)
        if overlap <= 0:
            continue
        blocked.append((r[2], r[3]) if long_along_z else (r[0], r[1]))
        if overlap > best:
            best, blocker = overlap, other
    free = _longest_free(along, blocked) if inside else 0.0
    return {
        "id": obj["id"],
        "label": _name(obj),
        "side": side,
        "freeSlotM": round(free, 4),
        "blockerId": blocker["id"] if blocker else None,
        "blocker": _name(blocker) if blocker else None,
    }


def _longest_free(span: Tuple[float, float], blocked: List[Tuple[float, float]]) -> float:
    lo, hi = span
    edges = sorted((max(a, lo), min(b, hi)) for a, b in blocked if b > lo and a < hi)
    best, cursor = 0.0, lo
    for a, b in edges:
        best = max(best, a - cursor)
        cursor = max(cursor, b)
    return max(best, hi - cursor)


def _largest_circle(room: Rect, rects: Sequence[Rect]) -> float:
    """Diameter of the largest free circle with its centre on a ``GRID_STEP_M`` grid."""
    best = 0.0
    nx = int((room[1] - room[0]) / GRID_STEP_M)
    nz = int((room[3] - room[2]) / GRID_STEP_M)
    for i in range(nx + 1):
        x = room[0] + i * GRID_STEP_M
        for k in range(nz + 1):
            z = room[2] + k * GRID_STEP_M
            r = min(x - room[0], room[1] - x, z - room[2], room[3] - z)
            if r <= best:
                continue
            for rect in rects:
                r = min(r, _distance(rect, x, z))
                if r <= best:
                    break
            best = max(best, r)
    return 2 * best


def _distance(rect: Rect, x: float, z: float) -> float:
    dx = max(rect[0] - x, 0.0, x - rect[1])
    dz = max(rect[2] - z, 0.0, z - rect[3])
    return math.hypot(dx, dz)


def _overlap(a: Rect, b: Rect) -> float:
    w = min(a[1], b[1]) - max(a[0], b[0])
    d = min(a[3], b[3]) - max(a[2], b[2])
    return w * d if w > 0 and d > 0 else 0.0


def _nearest_wall(x: float, z: float, room: Rect) -> str:
    d = {"+x": room[1] - x, "-x": x - room[0], "+z": room[3] - z, "-z": z - room[2]}
    return min(d, key=lambda k: (d[k], k))


# --- Helpers ------------------------------------------------------------------------------


def _obstacle(obj: Mapping[str, Any]) -> bool:
    if str(obj.get("label", "")) in FLOOR_COVERING_LABELS or _is_wall(obj, set(WALL_LABELS)):
        return False
    return float(obj["transform"]["position"][1]) <= FLOOR_TOLERANCE_M


def _footprint(obj: Mapping[str, Any]) -> Rect:
    x, _, z = (float(v) for v in obj["transform"]["position"])
    dims = obj["dimensionsM"]
    yaw = float((obj["transform"].get("rotation") or (0, 0, 0))[1])
    c, s = abs(math.cos(yaw)), abs(math.sin(yaw))
    w, d = float(dims["width"]), float(dims["depth"])
    hx, hz = (w * c + d * s) / 2, (w * s + d * c) / 2
    return x - hx, x + hx, z - hz, z + hz


def _area(rect: Rect) -> float:
    return (rect[1] - rect[0]) * (rect[3] - rect[2])


def _height(obj: Mapping[str, Any]) -> float:
    return float(obj["dimensionsM"]["height"])


def _name(obj: Optional[Mapping[str, Any]]) -> str:
    return str((obj or {}).get("label", "object")).replace("_", " ")


def _finding(object_id: str, rule: str, severity: str, detail: str) -> Dict[str, Any]:
    return {
        "objectId": object_id,
        "rule": rule,
        "severity": severity,
        "evidence": "rule_check",
        "detail": detail,
    }


def _run_id(module_id, room_session, profile, interventions) -> str:
    payload = json.dumps(
        [module_id, room_session, profile, interventions], sort_keys=True, ensure_ascii=False
    )
    return f"run_{module_id}_{hashlib.sha256(payload.encode('utf-8')).hexdigest()[:12]}"
