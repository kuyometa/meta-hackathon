"""Deterministic layout fix for a reconstructed room (issue #33).

It runs after the perception pipeline (#32) and before physics and rendering, and
mirrors the human's reference (``sam3d-test/layout.html``, ``fix=1``). The user
fine-tunes the result in the twin editor afterwards.

Rules (room frame from contracts/README.md: y up, ``position`` = base-footprint centre):

1. **One floor.** Every floor-standing object is snapped so its base sits on y = 0.
   An object is *wall-mounted*, and left exactly as is, if
   ``attributes.mount == "wall"`` or its ``label`` is in ``wall_labels``
   (default ``WALL_LABELS``). ``attributes.mount == "floor"`` overrides the label set,
   except for ``WALL_MOUNTED_LABELS`` (air conditioner, picture frame, …), which are
   always wall-mounted (#78).
2. **Push apart overlaps in x/z.** Footprints are axis-aligned boxes from
   ``dimensionsM`` (width along local x, depth along local z) turned by the yaw
   (``rotation[1]``). For each overlapping pair of floor objects, the **smaller** one
   (by volume; on a tie the later one in input order) moves along the axis of least
   overlap, away from the other, by the overlap plus ``gap_m`` (3 cm). The largest
   object therefore never moves for a smaller one. Passes repeat until nothing
   overlaps, for at most ``max_passes`` (30). With room dimensions, an object is
   clamped so its footprint stays inside the room. If that clamp leaves the pair
   overlapping, the move tries the other axis, then the far side of the larger object.
   This is an addition to the reference, needed when the room edge is close. Any
   overlap still left is reported in ``warnings``. Floor coverings
   (``FLOOR_COVERING_LABELS``: rug, carpet, mat) are skipped: furniture stands on them.
3. **Wall-mounted items onto their wall** (#78, ADR-0005; only with room dimensions and
   ``mount_walls=True``, the default). Each wall item keeps its height (y > 0) and is
   moved onto its wall (``attributes.wall`` if set, else the nearest one) with its back
   against it: the yaw turns its front (local
   +z) into the room, and its centre sits ``depth / 2`` in front of the wall plane. It
   is clamped inside the wall span and below ``ceiling_m`` (default: the room height).
   It is marked ``physics.mobility = "static"`` and ``attributes.mount = "wall"``, so
   the engines treat it as fixed, and it never takes part in the floor snap or the
   overlap pass (that is what removes the bookshelf / air-conditioner overlap of #35).

4. **Stacking** (#105). A floor object whose base is within ``STACK_TOLERANCE_M``
   (0.15 m) of another floor object's top, measured relative to that object's base
   before the floor snap, and whose footprint lies at least ``STACK_MIN_INSIDE`` (50%)
   inside the other's footprint, **rests on it** (view B: the skateboard on top of the
   bookshelf). It gets ``position.y`` = the supporter's top and
   ``attributes.supportedBy`` = the supporter's id, keeps its x/z offset to the supporter
   (it moves with it in the overlap pass), and takes no part in the overlap pass itself.
   The supporter has the larger footprint and is not stacked itself (one level only).
   Floor coverings neither stack nor support. The engines then treat it as an elevated
   free body: it can slide and fall in the shake. Moves: ``reason`` ``stack``.

The function is pure: same input, same output. Units: meters.
"""

from __future__ import annotations

import copy
import math
from typing import Any, Dict, Iterable, List, Mapping, Optional, Sequence, Tuple

WALL_MOUNTED_LABELS = frozenset(
    {"air_conditioner", "picture_frame", "curtain", "mirror", "tv_wall", "wall_shelf"}
)
"""Labels that are wall-mounted by definition (issue #78, ADR-0005)."""

WALL_LABELS = (
    frozenset({"television", "tv", "shelf", "curtain", "window", "socket"}) | WALL_MOUNTED_LABELS
)
"""Default labels kept off the floor (#33 set plus the #78 wall-mounted labels)."""

FLOOR_COVERING_LABELS = frozenset({"rug", "carpet", "mat"})
"""Flat floor coverings: snapped to the floor, but furniture may stand on them, so they
take no part in the overlap pass (#78: the demo bedroom's rug lies under the bed)."""

FACING_YAW = {"+x": -math.pi / 2, "-x": math.pi / 2, "+z": math.pi, "-z": 0.0}
"""Yaw that turns an object's front (local +z) away from the given wall into the room
(contracts/README.md: ``rotation [0, -π/2, 0]`` faces −x)."""
STACK_TOLERANCE_M = 0.15
"""Base-to-top distance within which an object rests on another (#105)."""
STACK_MIN_INSIDE = 0.5
"""Share of the object's footprint that must lie inside the supporter's (#105)."""
GAP_M = 0.03
MAX_PASSES = 30
EPS = 1e-9


def fix_layout(
    objects: Sequence[Mapping[str, Any]],
    room_dimensions: Optional[Mapping[str, Any]] = None,
    *,
    wall_labels: Iterable[str] = WALL_LABELS,
    gap_m: float = GAP_M,
    max_passes: int = MAX_PASSES,
    mount_walls: bool = True,
    ceiling_m: Optional[float] = None,
) -> Dict[str, Any]:
    """Return ``{"objects": corrected copy, "moves": [...], "warnings": [...]}``.

    Each move is ``{"objectId", "axis": "x" | "y" | "z", "deltaM", "reason"}`` with
    ``reason`` ``floor_snap``, ``overlap``, ``wall_mount`` or ``stack``. The input is not
    modified.
    """
    walls = set(wall_labels)
    fixed = [copy.deepcopy(dict(o)) for o in objects]
    moves: List[Dict[str, Any]] = []
    warnings: List[str] = []

    floor = [o for o in fixed if not _is_wall(o, walls)]
    solid = [o for o in floor if str(o.get("label", "")) not in FLOOR_COVERING_LABELS]
    stacked = _find_stacked(solid)
    offsets = {
        id(o): (_position(o)[0] - _position(sup)[0], _position(o)[2] - _position(sup)[2])
        for o, sup in stacked
    }
    stacked_ids = set(offsets)
    floor = [o for o in floor if id(o) not in stacked_ids]
    solid = [o for o in solid if id(o) not in stacked_ids]
    if mount_walls and _room_half_extents(room_dimensions) is not None:
        ceiling = ceiling_m if ceiling_m is not None else (room_dimensions or {}).get("height")
        for obj in fixed:
            if _is_wall(obj, walls):
                moves.extend(_mount_on_wall(obj, room_dimensions, ceiling))

    # 1. One floor.
    for obj in floor:
        position = _position(obj)
        if abs(position[1]) > EPS:
            moves.append(_move(obj["id"], "y", -position[1], "floor_snap"))
            position[1] = 0.0
            obj.setdefault("attributes", {})["heightFromFloorM"] = 0.0

    # 2. Push apart overlaps, smallest first to move.
    bounds = _room_half_extents(room_dimensions)
    order = {id(o): i for i, o in enumerate(fixed)}
    for _ in range(max_passes):
        moved = False
        for i in range(len(solid)):
            for j in range(i + 1, len(solid)):
                a, b = solid[i], solid[j]
                overlap = _overlap(a, b)
                if overlap is None:
                    continue
                small, big = _smaller_first(a, b, order)
                axis, applied = _separate(small, big, overlap, gap_m, bounds)
                if abs(applied) > EPS:
                    moves.append(_move(small["id"], "xyz"[axis], applied, "overlap"))
                    moved = True
        if not moved:
            break

    # 4. Stacked objects onto their supporter's top, at their x/z offset.
    for obj, sup in stacked:
        position, base = _position(obj), _position(sup)
        dx, dz = offsets[id(obj)]
        top = base[1] + float(sup["dimensionsM"]["height"])
        for axis, value in ((0, base[0] + dx), (1, top), (2, base[2] + dz)):
            if abs(value - position[axis]) > EPS:
                moves.append(_move(obj["id"], "xyz"[axis], value - position[axis], "stack"))
                position[axis] = value
        attributes = obj.setdefault("attributes", {})
        attributes["supportedBy"] = sup["id"]
        attributes["heightFromFloorM"] = round(top, 4)

    remaining = [
        (solid[i]["id"], solid[j]["id"])
        for i in range(len(solid))
        for j in range(i + 1, len(solid))
        if _overlap(solid[i], solid[j]) is not None
    ]
    if remaining:
        pairs = ", ".join(f"{a}/{b}" for a, b in remaining)
        warnings.append(f"Overlaps left after {max_passes} passes: {pairs}")
    return {"objects": fixed, "moves": moves, "warnings": warnings}


def _find_stacked(solid: Sequence[Dict[str, Any]]) -> List[Tuple[Dict[str, Any], Dict[str, Any]]]:
    """``[(object, supporter)]`` in input order (rule 4)."""
    found = {}
    for obj in solid:
        best = None
        for sup in solid:
            if sup is obj or _area(sup) <= _area(obj):
                continue
            gap = abs(_position(obj)[1] - _position(sup)[1] - float(sup["dimensionsM"]["height"]))
            if gap > STACK_TOLERANCE_M or _inside_share(obj, sup) < STACK_MIN_INSIDE:
                continue
            key = (gap, str(sup.get("id")))
            if best is None or key < best[0]:
                best = (key, sup)
        if best is not None:
            found[id(obj)] = (obj, best[1])
    return [(o, sup) for o, sup in found.values() if id(sup) not in found]


def _area(obj: Mapping[str, Any]) -> float:
    hx, hz = _half_extents(obj)
    return 4 * hx * hz


def _inside_share(obj: Dict[str, Any], sup: Dict[str, Any]) -> float:
    overlap = _overlap(obj, sup)
    if overlap is None:
        return 0.0
    hx, hz = _half_extents(obj)
    return min(overlap[0], 2 * hx) * min(overlap[1], 2 * hz) / max(4 * hx * hz, EPS)


def nearest_wall(x: float, z: float, width: float, length: float) -> str:
    """``+x``, ``-x``, ``+z`` or ``-z``: the wall plane closest to (x, z)."""
    distances = {
        "+x": abs(width / 2 - x),
        "-x": abs(width / 2 + x),
        "+z": abs(length / 2 - z),
        "-z": abs(length / 2 + z),
    }
    return min(distances, key=lambda k: (distances[k], k))


def _mount_on_wall(obj: Dict[str, Any], room: Mapping[str, Any], ceiling) -> List[Dict[str, Any]]:
    width, length = float(room["width"]), float(room["length"])
    position = _position(obj)
    dims = obj["dimensionsM"]
    w, h, d = float(dims["width"]), float(dims["height"]), float(dims["depth"])
    # attributes.wall: assigned before the room box existed (metric scale, #103).
    wall = (obj.get("attributes") or {}).get("wall")
    if wall not in FACING_YAW:
        wall = nearest_wall(position[0], position[2], width, length)
    rotation = [float(v) for v in obj["transform"].get("rotation", (0.0, 0.0, 0.0))]
    rotation[1] = FACING_YAW[wall]
    obj["transform"]["rotation"] = rotation

    target = list(position)
    sign = 1.0 if wall[0] == "+" else -1.0
    if wall[1] == "x":
        target[0] = sign * (width / 2 - d / 2)
        limit = max(length / 2 - w / 2, 0.0)
        target[2] = min(max(target[2], -limit), limit)
    else:
        target[2] = sign * (length / 2 - d / 2)
        limit = max(width / 2 - w / 2, 0.0)
        target[0] = min(max(target[0], -limit), limit)
    if ceiling is not None:
        target[1] = min(target[1], max(float(ceiling) - h, 0.0))
    target[1] = max(target[1], 0.0)

    moves = [
        _move(obj["id"], axis, target[i] - position[i], "wall_mount")
        for i, axis in enumerate("xyz")
        if abs(target[i] - position[i]) > EPS
    ]
    obj["transform"]["position"] = [round(v, 6) + 0.0 for v in target]
    obj.setdefault("physics", {})["mobility"] = "static"
    attributes = obj.setdefault("attributes", {})
    attributes["mount"] = "wall"
    attributes["heightFromFloorM"] = round(target[1], 4)
    return moves


def _is_wall(obj: Mapping[str, Any], walls: set) -> bool:
    if str(obj.get("label", "")) in WALL_MOUNTED_LABELS:
        return True  # wall-mounted by definition (#78), even if an earlier step said floor
    mount = (obj.get("attributes") or {}).get("mount")
    if mount in ("wall", "floor"):
        return mount == "wall"
    return str(obj.get("label", "")) in walls


def _position(obj: Dict[str, Any]) -> List[float]:
    transform = obj.setdefault("transform", {})
    position = [float(v) for v in transform.get("position", (0.0, 0.0, 0.0))]
    transform["position"] = position
    return position


def _half_extents(obj: Mapping[str, Any]) -> Tuple[float, float]:
    dims = obj["dimensionsM"]
    yaw = float(((obj.get("transform") or {}).get("rotation") or (0, 0, 0))[1])
    c, s = abs(math.cos(yaw)), abs(math.sin(yaw))
    w, d = float(dims["width"]) / 2, float(dims["depth"]) / 2
    return c * w + s * d, s * w + c * d


def _overlap(a: Dict[str, Any], b: Dict[str, Any]) -> Optional[Tuple[float, float]]:
    pa, pb = _position(a), _position(b)
    ax, az = _half_extents(a)
    bx, bz = _half_extents(b)
    ox = min(pa[0] + ax, pb[0] + bx) - max(pa[0] - ax, pb[0] - bx)
    oz = min(pa[2] + az, pb[2] + bz) - max(pa[2] - az, pb[2] - bz)
    if ox > EPS and oz > EPS:
        return ox, oz
    return None


def _volume(obj: Mapping[str, Any]) -> float:
    dims = obj["dimensionsM"]
    return float(dims["width"]) * float(dims["height"]) * float(dims["depth"])


def _smaller_first(a, b, order):
    va, vb = _volume(a), _volume(b)
    if va < vb or (va == vb and order[id(a)] > order[id(b)]):
        return a, b
    return b, a


def _room_half_extents(dims: Optional[Mapping[str, Any]]) -> Optional[Tuple[float, float]]:
    if not dims or not dims.get("width") or not dims.get("length"):
        return None
    return float(dims["width"]) / 2, float(dims["length"]) / 2


def _separate(small, big, overlap, gap_m, bounds) -> Tuple[int, float]:
    """Move ``small`` off ``big``.

    Preferred: along the least-overlap axis, away from ``big``, by overlap + gap. If the
    room bounds clamp that move so the pair still overlaps, try the other axis, then
    crossing to the far side of ``big`` on each axis. If nothing resolves the pair, keep
    the preferred (clamped) move and let later passes or the warning handle it.
    """
    least = 0 if overlap[0] <= overlap[1] else 2
    candidates = []
    for axis in (least, 2 - least):
        away = 1.0 if _position(small)[axis] >= _position(big)[axis] else -1.0
        candidates.append((axis, away * (overlap[axis // 2] + gap_m)))
    for axis in (least, 2 - least):
        gap = abs(_position(small)[axis] - _position(big)[axis])
        reach = _half_extents(small)[axis // 2] + _half_extents(big)[axis // 2]
        toward = -1.0 if _position(small)[axis] >= _position(big)[axis] else 1.0
        candidates.append((axis, toward * (gap + reach + gap_m)))

    start = list(_position(small))
    for axis, delta in candidates:
        applied = _shift(small, axis, delta, bounds)
        if _overlap(small, big) is None:
            return axis, applied
        small["transform"]["position"] = list(start)
    axis, delta = candidates[0]
    return axis, _shift(small, axis, delta, bounds)


def _shift(obj: Dict[str, Any], axis: int, delta: float, bounds) -> float:
    position = _position(obj)
    target = position[axis] + delta
    if bounds is not None:
        half = _half_extents(obj)[0 if axis == 0 else 1]
        limit = bounds[0 if axis == 0 else 1] - half
        target = min(max(target, -limit), limit) if limit > 0 else 0.0
    applied = target - position[axis]
    position[axis] = round(target, 6)
    return applied


def _move(object_id: str, axis: str, delta: float, reason: str) -> Dict[str, Any]:
    return {"objectId": object_id, "axis": axis, "deltaM": round(delta, 4), "reason": reason}
