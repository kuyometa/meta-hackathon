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

**Routes** (``routes``, #179): for each door and each target (desk, bed; also a moved one,
since moving it is the fix), a ``ROUTE_WIDTH_M`` (0.9 m) wheelchair path from just inside
the door (half the route width in from the wall) to the centre of the target's approach
slot (in the middle of its longest free stretch, else the middle of its open side). Grid
A* on ``ROUTE_CELL_M`` (5 cm) cells, 8-connected, with the walls and every remaining
obstacle (the target too) grown by half the route width; the path is then reduced to its
corner points (line of sight on the grid). ``clear`` if it arrives; else ``blocked``,
ending at the reachable cell nearest the goal, with ``blockedBy`` the obstacle whose grown
footprint covers the goal (else the one nearest to where the route stops).
"""

from __future__ import annotations

import hashlib
import heapq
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
ROUTE_WIDTH_M = 0.9
ROUTE_CELL_M = 0.05
FLOOR_TOLERANCE_M = 0.05
TARGET_LABELS = ("desk", "bed")
ROUTE_TARGET_LABELS = ("bed", "desk")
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
        "routes": routes(room_session, interventions),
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


# --- Routes -----------------------------------------------------------------------------


def routes(
    room_session: Mapping[str, Any], interventions: Sequence[Mapping[str, Any]] = ()
) -> List[Dict[str, Any]]:
    """Wheelchair routes from each door to each target's approach slot (see module doc)."""
    moved = {i.get("objectId") for i in interventions if i.get("type") == "move_object"}
    everything = [o for o in room_session.get("objects", []) if _obstacle(o)]
    rects = [(o, _footprint(o)) for o in everything if o.get("id") not in moved]
    dims = room_session.get("room", {}).get("dimensionsM") or {}
    half_w, half_l = float(dims.get("width", 0)) / 2, float(dims.get("length", 0)) / 2
    room: Rect = (-half_w, half_w, -half_l, half_l)
    grid = _Grid(room, [(o, _grow(r, ROUTE_WIDTH_M / 2)) for o, r in rects])
    out = []
    for opening in room_session.get("openings") or []:
        if opening.get("kind") != "door":
            continue
        start = _door_start(opening, room)
        for label in ROUTE_TARGET_LABELS:
            for obj in everything:
                if obj.get("label") != label:
                    continue
                target = _target(obj, _footprint(obj), room, rects)
                goal = target["slotCentre"]
                path, arrived = grid.path(start, goal)
                blocked_by = None
                if not arrived:
                    blocked_by = grid.blocker(goal, path[-1] if path else start, exclude=obj)
                route_id = f"route_{label}"
                if any(r["id"] == route_id for r in out):
                    route_id = f"route_{label}_{obj['id']}_{opening['id']}"
                if len(path) < 2:
                    path = [start, path[-1] if path else start]
                out.append(
                    {
                        "id": route_id,
                        "fromId": opening["id"],
                        "toId": obj["id"],
                        "status": "clear" if arrived else "blocked",
                        "widthM": ROUTE_WIDTH_M,
                        "points": [[round(x, 2), round(z, 2)] for x, z in path],
                        "blockedBy": blocked_by,
                    }
                )
    return out


def _door_start(opening, room: Rect) -> Tuple[float, float]:
    x, _, z = (float(v) for v in opening["position"])
    inset = ROUTE_WIDTH_M / 2
    wall = _nearest_wall(x, z, room)
    if wall == "+z":
        return x, room[3] - inset
    if wall == "-z":
        return x, room[2] + inset
    if wall == "+x":
        return room[1] - inset, z
    return room[0] + inset, z


def _grow(rect: Rect, by: float) -> Rect:
    return rect[0] - by, rect[1] + by, rect[2] - by, rect[3] + by


class _Grid:
    def __init__(self, room: Rect, grown):
        self.room, self.grown, self.h = room, grown, ROUTE_CELL_M
        inset = ROUTE_WIDTH_M / 2
        self.nx = int(round((room[1] - room[0]) / self.h))
        self.nz = int(round((room[3] - room[2]) / self.h))
        self.free = [
            [self._free_point(self._x(i), self._z(k), inset) for k in range(self.nz + 1)]
            for i in range(self.nx + 1)
        ]

    def _x(self, i):
        return self.room[0] + i * self.h

    def _z(self, k):
        return self.room[2] + k * self.h

    def _cell(self, x, z):
        i = min(max(int(round((x - self.room[0]) / self.h)), 0), self.nx)
        k = min(max(int(round((z - self.room[2]) / self.h)), 0), self.nz)
        return i, k

    def _free_point(self, x, z, inset):
        if not (self.room[0] + inset - 1e-9 <= x <= self.room[1] - inset + 1e-9):
            return False
        if not (self.room[2] + inset - 1e-9 <= z <= self.room[3] - inset + 1e-9):
            return False
        return all(not (r[0] < x < r[1] and r[2] < z < r[3]) for _, r in self.grown)

    def path(self, start, goal):
        """``(points, arrived)``: corner points from ``start``; ``arrived`` if at ``goal``."""
        s, g = self._cell(*start), self._cell(*goal)
        if not self.free[s[0]][s[1]]:
            return [start], False
        dist = {s: 0.0}
        prev: Dict[Tuple[int, int], Tuple[int, int]] = {}
        heap = [(self._h(s, g), 0.0, s)]
        best = s
        while heap:
            _, d, c = heapq.heappop(heap)
            if d > dist.get(c, math.inf):
                continue
            if self._h(c, g) < self._h(best, g) or (
                self._h(c, g) == self._h(best, g) and d < dist[best]
            ):
                best = c
            if c == g:
                break
            for di in (-1, 0, 1):
                for dk in (-1, 0, 1):
                    if di == dk == 0:
                        continue
                    n = (c[0] + di, c[1] + dk)
                    if not (0 <= n[0] <= self.nx and 0 <= n[1] <= self.nz):
                        continue
                    if not self.free[n[0]][n[1]]:
                        continue
                    if (
                        di
                        and dk
                        and not (self.free[c[0] + di][c[1]] and self.free[c[0]][c[1] + dk])
                    ):
                        continue
                    nd = d + math.hypot(di, dk)
                    if nd < dist.get(n, math.inf) - 1e-12:
                        dist[n], prev[n] = nd, c
                        heapq.heappush(heap, (nd + self._h(n, g), nd, n))
        end = g if g in dist else best
        cells = [end]
        while cells[-1] != s:
            cells.append(prev[cells[-1]])
        cells.reverse()
        corners = self._simplify(cells)
        points = [(self._x(i), self._z(k)) for i, k in corners]
        points[0] = start
        if end == g:
            points[-1] = goal
        return points, end == g

    @staticmethod
    def _h(a, b):
        return math.hypot(a[0] - b[0], a[1] - b[1])

    def _simplify(self, cells):
        out, i = [cells[0]], 0
        while i < len(cells) - 1:
            j = len(cells) - 1
            while j > i + 1 and not self._sight(cells[i], cells[j]):
                j -= 1
            out.append(cells[j])
            i = j
        return out

    def _sight(self, a, b):
        steps = int(max(abs(b[0] - a[0]), abs(b[1] - a[1])) * 2) + 1
        for t in range(steps + 1):
            i = a[0] + (b[0] - a[0]) * t / steps
            k = a[1] + (b[1] - a[1]) * t / steps
            for ci in {math.floor(i), math.ceil(i)}:
                for ck in {math.floor(k), math.ceil(k)}:
                    if not self.free[ci][ck]:
                        return False
        return True

    def blocker(self, goal, stop, exclude=None) -> Optional[str]:
        gx, gz = goal
        covering = [
            o for o, r in self.grown if o is not exclude and r[0] < gx < r[1] and r[2] < gz < r[3]
        ]
        pool = covering or [o for o, _ in self.grown if o is not exclude]
        if not pool:
            return None
        rects = {id(o): r for o, r in self.grown}
        return min(pool, key=lambda o: (_distance(rects[id(o)], *stop), o["id"]))["id"]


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
    free, lo, hi = _longest_free_span(along, blocked) if inside else (0.0, along[0], along[0])
    centre_along = (lo + hi) / 2 if free >= SLOT_WIDTH_M else (along[0] + along[1]) / 2
    depth_centre = {
        "+x": x1 + SLOT_DEPTH_M / 2,
        "-x": x0 - SLOT_DEPTH_M / 2,
        "+z": z1 + SLOT_DEPTH_M / 2,
        "-z": z0 - SLOT_DEPTH_M / 2,
    }[side]
    slot = (depth_centre, centre_along) if long_along_z else (centre_along, depth_centre)
    return {
        "slotCentre": slot,
        "id": obj["id"],
        "label": _name(obj),
        "side": side,
        "freeSlotM": round(free, 4),
        "blockerId": blocker["id"] if blocker else None,
        "blocker": _name(blocker) if blocker else None,
    }


def _longest_free_span(span, blocked) -> Tuple[float, float, float]:
    """``(length, start, end)`` of the longest stretch of ``span`` not in ``blocked``."""
    lo, hi = span
    edges = sorted((max(a, lo), min(b, hi)) for a, b in blocked if b > lo and a < hi)
    best, cursor = (0.0, lo, lo), lo
    for a, b in edges:
        if a - cursor > best[0]:
            best = (a - cursor, cursor, a)
        cursor = max(cursor, b)
    if hi - cursor > best[0]:
        best = (hi - cursor, cursor, hi)
    return best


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
