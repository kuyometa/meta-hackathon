"""Deterministic layout fix for a reconstructed room (issue #33).

It runs after the perception pipeline (#32) and before physics and rendering, and
mirrors the human's reference (``sam3d-test/layout.html``, ``fix=1``). The user
fine-tunes the result in the twin editor afterwards.

Rules (room frame from contracts/README.md: y up, ``position`` = base-footprint centre):

1. **One floor.** Every floor-standing object is snapped so its base sits on y = 0.
   An object is *wall-mounted*, and left exactly as is, if
   ``attributes.mount == "wall"`` or its ``label`` is in ``wall_labels``
   (default ``WALL_LABELS``). ``attributes.mount == "floor"`` overrides the label set.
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
   overlap still left is reported in ``warnings``.

The function is pure: same input, same output. Units: meters.
"""

from __future__ import annotations

import copy
import math
from typing import Any, Dict, Iterable, List, Mapping, Optional, Sequence, Tuple

WALL_LABELS = frozenset({"television", "tv", "shelf", "curtain", "window", "socket"})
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
) -> Dict[str, Any]:
    """Return ``{"objects": corrected copy, "moves": [...], "warnings": [...]}``.

    Each move is ``{"objectId", "axis": "x" | "y" | "z", "deltaM", "reason"}`` with
    ``reason`` ``floor_snap`` or ``overlap``. The input is not modified.
    """
    walls = set(wall_labels)
    fixed = [copy.deepcopy(dict(o)) for o in objects]
    moves: List[Dict[str, Any]] = []
    warnings: List[str] = []

    floor = [o for o in fixed if not _is_wall(o, walls)]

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
        for i in range(len(floor)):
            for j in range(i + 1, len(floor)):
                a, b = floor[i], floor[j]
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

    remaining = [
        (floor[i]["id"], floor[j]["id"])
        for i in range(len(floor))
        for j in range(i + 1, len(floor))
        if _overlap(floor[i], floor[j]) is not None
    ]
    if remaining:
        pairs = ", ".join(f"{a}/{b}" for a, b in remaining)
        warnings.append(f"Overlaps left after {max_passes} passes: {pairs}")
    return {"objects": fixed, "moves": moves, "warnings": warnings}


def _is_wall(obj: Mapping[str, Any], walls: set) -> bool:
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
