"""Doors and windows from the scan become ``openings[]``, not objects (issue #78, ADR-0005).

The backend sends ``door`` and ``window`` through SAM 3 and SAM 3D like the furniture
(#79), so each arrives as a twin entry in the room frame (after
:func:`~safetwin_sim.perception.metric_scale.apply_metric_scale`, so it is metric). This
module moves those entries to ``openings[]`` (contracts ``room-session`` ``opening``):

* **Wall:** the room wall nearest to the entry's footprint centre.
* **position:** the centre of the opening's bottom edge **on that wall plane**: the
  along-wall coordinate is the entry's centre (clamped inside the wall), y = 0 for doors
  and the entry's base height (sill) for windows.
* **widthM:** the entry's horizontal extent along the wall (the larger of width/depth,
  since a door seen face-on is wide and thin). **heightM:** its height.
* **id:** ``door_01``, ``door_02``, … and ``window_01``, … in order of entry id.

Deterministic, no I/O.
"""

from __future__ import annotations

from typing import Any, Dict, List, Mapping, Sequence, Tuple

from safetwin_sim.layout_fix import nearest_wall

OPENING_LABELS = {"door": "door", "window": "window"}


def openings_from_detections(
    objects: Sequence[Mapping[str, Any]],
    room_dimensions: Mapping[str, Any],
    *,
    existing: Sequence[Mapping[str, Any]] = (),
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]], List[str]]:
    """Split door/window entries out of ``objects``.

    Returns ``(remaining_objects, openings, warnings)``; ``openings`` includes
    ``existing`` first (e.g. a door marked by a tap on the photo).
    """
    width = float(room_dimensions["width"])
    length = float(room_dimensions["length"])
    remaining: List[Dict[str, Any]] = []
    openings: List[Dict[str, Any]] = [dict(o) for o in existing]
    used = {str(o.get("id")) for o in openings}
    warnings: List[str] = []

    for obj in sorted(objects, key=lambda o: str(o["id"])):
        kind = OPENING_LABELS.get(str(obj.get("label")))
        if kind is None:
            remaining.append(dict(obj))
            continue
        x, y, z = (float(v) for v in obj["transform"]["position"])
        dims = obj["dimensionsM"]
        wall = nearest_wall(x, z, width, length)
        along_x = wall in ("+z", "-z")
        half_wall = (width if along_x else length) / 2
        opening_width = max(float(dims["width"]), float(dims["depth"]))
        along = x if along_x else z
        limit = max(half_wall - opening_width / 2, 0.0)
        if abs(along) > limit:
            warnings.append(f"{obj['id']}: {kind} moved inside the {wall} wall")
            along = max(-limit, min(limit, along))
        fixed = (1 if wall[0] == "+" else -1) * (length / 2 if along_x else width / 2)
        position = [along, 0.0, fixed] if along_x else [fixed, 0.0, along]
        position[1] = 0.0 if kind == "door" else max(y, 0.0)
        oid = _next_id(kind, used)
        used.add(oid)
        openings.append(
            {
                "id": oid,
                "kind": kind,
                "position": [round(v, 4) + 0.0 for v in position],
                "widthM": round(opening_width, 4),
                "heightM": round(float(dims["height"]), 4),
            }
        )
    if not any(o.get("kind") == "door" for o in openings):
        warnings.append("No door found: mark it on the photo (one tap) to model the exit.")
    return remaining, openings, warnings


def _next_id(kind: str, used: set) -> str:
    n = 1
    while f"{kind}_{n:02d}" in used:
        n += 1
    return f"{kind}_{n:02d}"
