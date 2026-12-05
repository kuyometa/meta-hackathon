"""Automatic metric scale from known object sizes (issue #78, ADR-0005).

SAM 3D's layout is consistent across objects only up to one unknown scale. Rooms contain
standard furniture, so the scale is estimated from **anchor** objects whose typical size
is known:

1. For each anchor with a prior ``(w, h, d)``, the three SAM 3D bounding-box axes and the
   three prior axes are **both sorted** and divided pairwise (``prior / sam``). Sorting
   makes the ratio independent of how the object is turned.
2. ``s`` = the **median of all those ratios** (three per anchor). With fewer than
   ``MIN_ANCHORS`` anchors there is no scale: the twin is returned unchanged with a
   warning.
3. Positions (x, y, z), sizes and the room are multiplied by ``s``.
4. **Plausibility clamp:** the viewer fits each GLB to ``dimensionsM`` per axis, so a
   clamp reshapes the real mesh; it is used only where sizes are standard (leader review
   on #83). After scaling, an axis **outside its plausible range** is set to the prior
   value, flagged in the report, and the object's ``dimensionsM.confidence`` is lowered.

   * **Which objects:** ``STANDARD_SIZE_LABELS`` (the anchors plus table, dresser,
     tv_stand) on their **height** only: a footprint seen at an angle varies more, and a
     clamped footprint visibly stretches the mesh (#105: the bookshelf's 0.50 m depth is
     plausible). Doors and windows (``OPENING_LABELS``) clamp every axis, since they become
     openings without a mesh. Decor and soft items are not clamped, except physically
     impossible values (``IMPOSSIBLE_ONLY``: rug height, curtain depth). Everything else
     keeps its scanned shape.
   * **Range:** ``[prior / 1.5, prior × 1.5]`` (``CLAMP_FACTOR``), or a per-label override
     in ``RANGE_OVERRIDES`` (bed height 0.3–1.3 m: headboards).
   * Height is compared with the prior height; the two horizontal axes are compared
     sorted (larger with larger), since width/depth depend on orientation.
   * (The issue says "pulled to the bound"; ADR-0005's example, a 0.45 m desk → 0.75 m,
     and the acceptance range 0.65–0.85 m both mean the prior value, which is what this
     does.) The priors themselves stay the backend's table.
5. **Room** (#103: tight walls). Each wall item (``attributes.mount == "wall"`` or a
   wall-mounted label) is assigned, in ``attributes.wall`` (``+x``/``-x``/``+z``/``-z``),
   to the nearest side of the **floor objects'** footprint, i.e. before the walls exist, so
   a room box made wider by margins can't pull it to the wrong wall. **Exception (#105):**
   a wall item directly above a floor object that stands against a wall takes that
   object's wall (view B: the air conditioner above the bookshelf goes on the bookshelf's
   back wall, not the nearer side wall). "Above" = its centre within ``ABOVE_REACH_M``
   (0.35 m) of the object's footprint in x/z and its base above the object's mid-height;
   "against a wall" = a footprint edge within ``AGAINST_WALL_M`` (0.3 m) of a side.
   The walls are then the footprint of all objects except floor coverings, plus
   ``ROOM_MARGIN_M`` (0.1 m), so they touch the outermost objects; ``MIN_ROOM_M`` ×
   ``MIN_ROOM_M`` only applies when the objects span less. The room is re-centred on the
   origin. The ceiling is the prior ``CEILING_M`` (2.6 m), not the object spread.

``priors`` is passed in by the backend (its #56 category table); simulation keeps no size
table of its own. Sizes keep ``source: model_estimate``; ``confidence`` reflects the
spread of the anchor ratios (see :func:`_confidence`). Deterministic, no I/O.
"""

from __future__ import annotations

import copy
import math
import statistics
from typing import Any, Dict, List, Mapping, Optional, Sequence, Tuple

Size = Tuple[float, float, float]

ANCHOR_LABELS = frozenset(
    {
        "bed",
        "desk",
        "chair",
        "office_chair",
        "armchair",
        "sofa",
        "bookshelf",
        "wardrobe",
        "door",
        "air_conditioner",
    }
)
MIN_ANCHORS = 2
CLAMP_FACTOR = 1.5
CEILING_M = 2.6
ROOM_MARGIN_M = 0.1
MIN_ROOM_M = 2.5
ABOVE_REACH_M = 0.35
"""A wall item counts as above a floor object within this x/z distance of its footprint."""
AGAINST_WALL_M = 0.3
"""A floor object stands against a side when its footprint edge is this close to it."""
CLAMPED_CONFIDENCE_FACTOR = 0.5
STANDARD_SIZE_LABELS = ANCHOR_LABELS | {"table", "dresser", "tv_stand"}
"""Categories with standardized sizes: their height is clamped."""
OPENING_LABELS = frozenset({"door", "window"})
"""Become openings (no mesh): clamped on every axis."""
IMPOSSIBLE_ONLY: Dict[str, frozenset] = {
    "rug": frozenset({"height"}),
    "carpet": frozenset({"height"}),
    "mat": frozenset({"height"}),
    "curtain": frozenset({"thin"}),
}
"""Decor/soft items: only these physically constrained axes are clamped (``thin`` = the
smaller horizontal axis, a curtain's depth)."""
RANGE_OVERRIDES: Dict[str, Dict[str, Tuple[float, float]]] = {"bed": {"height": (0.3, 1.3)}}
"""Plausible ranges (m) that replace ``[prior / 1.5, prior × 1.5]`` for one axis."""


def apply_metric_scale(
    objects: Sequence[Mapping[str, Any]],
    room: Mapping[str, Any],
    priors: Mapping[str, Sequence[float]],
    *,
    anchors: Sequence[str] = tuple(sorted(ANCHOR_LABELS)),
) -> Tuple[List[Dict[str, Any]], Dict[str, Any], Dict[str, Any]]:
    """Scale the twin to metres. Returns ``(objects, room, report)``; inputs are not changed.

    Args:
        objects: twin objects in the room frame (``transform.position``, ``dimensionsM``).
        room: the ``room`` part of the RoomSession (``dimensionsM``).
        priors: ``{label: (width, height, depth)}`` in metres (backend #56 table).
        anchors: labels used to estimate the scale.

    ``report`` = ``{"scale", "anchors": {objectId: {"label", "ratios"}}, "spread",
    "clamped": [{"objectId", "axis", "fromM", "toM"}], "warnings"}``.
    """
    objects = [copy.deepcopy(dict(o)) for o in objects]
    room = copy.deepcopy(dict(room))
    report: Dict[str, Any] = {
        "scale": None,
        "anchors": {},
        "spread": None,
        "clamped": [],
        "warnings": [],
    }
    anchor_set = set(anchors)

    ratios: List[float] = []
    for obj in sorted(objects, key=lambda o: str(o["id"])):
        label = str(obj.get("label"))
        prior = priors.get(label)
        if label not in anchor_set or prior is None:
            continue
        sam = sorted(_size(obj))
        if min(sam) <= 0:
            continue
        r = [p / s for p, s in zip(sorted(float(v) for v in prior), sam)]
        report["anchors"][obj["id"]] = {"label": label, "ratios": [round(v, 4) for v in r]}
        ratios.extend(r)

    if len(report["anchors"]) < MIN_ANCHORS:
        report["warnings"].append(
            f"Only {len(report['anchors'])} anchor object(s) with a known size; "
            f"need {MIN_ANCHORS}. Sizes are not scaled."
        )
        return objects, room, report

    scale = statistics.median(ratios)
    q1, _, q3 = statistics.quantiles(ratios, n=4, method="inclusive")
    spread = (q3 - q1) / scale
    report["scale"] = round(scale, 4)
    report["spread"] = round(spread, 4)
    confidence = _confidence(spread)

    for obj in objects:
        transform = obj.setdefault("transform", {})
        transform["position"] = [_r(v * scale) for v in transform.get("position", (0, 0, 0))]
        dims = obj["dimensionsM"]
        for axis in ("width", "height", "depth"):
            dims[axis] = _r(float(dims[axis]) * scale)
        dims["source"] = "model_estimate"
        dims["confidence"] = confidence
        prior = priors.get(str(obj.get("label")))
        if prior is not None:
            for axis, before, after in _clamp(dims, prior, str(obj.get("label"))):
                report["clamped"].append(
                    {"objectId": obj["id"], "axis": axis, "fromM": before, "toM": after}
                )
                dims["confidence"] = round(confidence * CLAMPED_CONFIDENCE_FACTOR, 2)
        attrs = obj.get("attributes")
        if isinstance(attrs, dict) and isinstance(attrs.get("heightFromFloorM"), (int, float)):
            attrs["heightFromFloorM"] = _r(attrs["heightFromFloorM"] * scale)

    room["dimensionsM"] = _room_box(objects, room.get("dimensionsM") or {})
    return objects, room, report


def make_metric_twin(
    room_session: Mapping[str, Any],
    priors: Mapping[str, Sequence[float]],
) -> Dict[str, Any]:
    """The whole #78 step on a RoomSession from the perception pipeline.

    1. :func:`apply_metric_scale` (anchor median, clamp, room box, 2.6 m ceiling);
    2. door/window entries → ``openings[]`` (:mod:`.openings`);
    3. the layout fix (#33) with wall mounting: wall items onto their wall, static;
       floor items on y = 0, overlaps pushed apart.

    Returns ``{"roomSession": new session, "report": scale report + "moves" +
    "warnings"}``. The input is not modified.
    """
    from safetwin_sim.layout_fix import fix_layout
    from safetwin_sim.perception.openings import openings_from_detections

    objects, room, report = apply_metric_scale(
        room_session.get("objects", []), room_session.get("room") or {}, priors
    )
    objects, openings, opening_warnings = openings_from_detections(
        objects, room["dimensionsM"], existing=room_session.get("openings") or []
    )
    layout = fix_layout(objects, room["dimensionsM"], ceiling_m=room["dimensionsM"]["height"])
    session = copy.deepcopy(dict(room_session))
    session.update({"room": room, "objects": layout["objects"], "openings": openings})
    report = {
        **report,
        "moves": layout["moves"],
        "warnings": report["warnings"] + opening_warnings + layout["warnings"],
    }
    return {"roomSession": session, "report": report}


def recentre(objects: List[Dict[str, Any]]) -> Tuple[float, float]:
    """Shift objects so their footprint is centred on x = z = 0. Returns the shift."""
    lo_x, hi_x, lo_z, hi_z = _footprint(objects)
    dx, dz = -(lo_x + hi_x) / 2, -(lo_z + hi_z) / 2
    for obj in objects:
        p = obj["transform"]["position"]
        p[0], p[2] = _r(p[0] + dx), _r(p[2] + dz)
    return dx, dz


# --- Helpers ------------------------------------------------------------------------------


def _size(obj: Mapping[str, Any]) -> Size:
    d = obj["dimensionsM"]
    return float(d["width"]), float(d["height"]), float(d["depth"])


def _clamp(dims: Dict[str, Any], prior: Sequence[float], label: str):
    """Set axes outside their plausible range to the prior (height vs height, sorted
    horizontal vs sorted horizontal). Returns ``[(axis, before, after)]``."""
    if label in OPENING_LABELS:
        allowed = {"height", "thin", "wide"}
    elif label in STANDARD_SIZE_LABELS:
        allowed = {"height"}
    else:
        allowed = set(IMPOSSIBLE_ONLY.get(label, ()))
    pw, ph, pd = (float(v) for v in prior)
    overrides = RANGE_OVERRIDES.get(label, {})
    changes = []
    if "height" in allowed and _off(dims["height"], ph, overrides.get("height")):
        changes.append(("height", dims["height"], ph))
    axes = sorted(("width", "depth"), key=lambda a: (dims[a], a))  # thin, wide
    for role, axis, target in zip(("thin", "wide"), axes, sorted((pw, pd))):
        if role in allowed and _off(dims[axis], target, overrides.get(axis)):
            changes.append((axis, dims[axis], target))
    for axis, _before, after in changes:
        dims[axis] = _r(after)
    return changes


def _off(value: float, prior: float, bounds: Optional[Tuple[float, float]] = None) -> bool:
    if prior <= 0 or value <= 0:
        return False
    lo, hi = bounds if bounds is not None else (prior / CLAMP_FACTOR, prior * CLAMP_FACTOR)
    return value < lo or value > hi


def _confidence(spread: float) -> float:
    """Heuristic label for the UI, not a probability: 0.7 for a tight anchor set
    (interquartile range ≤ 10% of the scale), falling linearly to 0.3 at ≥ 50%."""
    t = min(max((spread - 0.1) / 0.4, 0.0), 1.0)
    return round(0.7 - 0.4 * t, 2)


def _footprint(objects: Sequence[Mapping[str, Any]]) -> Tuple[float, float, float, float]:
    lo_x = lo_z = math.inf
    hi_x = hi_z = -math.inf
    for obj in objects:
        x, _, z = obj["transform"]["position"]
        w, _, d = _size(obj)
        yaw = float((obj["transform"].get("rotation") or (0, 0, 0))[1])
        c, s = abs(math.cos(yaw)), abs(math.sin(yaw))
        hx, hz = (w * c + d * s) / 2, (w * s + d * c) / 2
        lo_x, hi_x = min(lo_x, x - hx), max(hi_x, x + hx)
        lo_z, hi_z = min(lo_z, z - hz), max(hi_z, z + hz)
    return lo_x, hi_x, lo_z, hi_z


def _wall_of_object_below(
    item: Mapping[str, Any], floor: Sequence[Mapping[str, Any]], sides
) -> Optional[str]:
    """The wall of the floor object ``item`` hangs above, if that object stands against
    one (#105), else ``None``."""
    fx0, fx1, fz0, fz1 = sides
    x, y, z = (float(v) for v in item["transform"]["position"])
    best = None
    for obj in floor:
        lo_x, hi_x, lo_z, hi_z = _footprint([obj])
        reach = math.hypot(max(lo_x - x, 0.0, x - hi_x), max(lo_z - z, 0.0, z - hi_z))
        base = float(obj["transform"]["position"][1])
        if reach > ABOVE_REACH_M or y < base + _size(obj)[1] / 2:
            continue
        edges = {"+x": fx1 - hi_x, "-x": lo_x - fx0, "+z": fz1 - hi_z, "-z": lo_z - fz0}
        wall = min(edges, key=lambda k: (edges[k], k))
        if edges[wall] > AGAINST_WALL_M:
            continue
        key = (reach, -(base + _size(obj)[1]), str(obj.get("id")))
        if best is None or key < best[0]:
            best = (key, wall)
    return best[1] if best else None


def _room_box(objects: List[Dict[str, Any]], dims: Mapping[str, Any]) -> Dict[str, Any]:
    from safetwin_sim.layout_fix import FLOOR_COVERING_LABELS, WALL_LABELS, _is_wall

    walls = set(WALL_LABELS)
    solid = [o for o in objects if str(o.get("label")) not in FLOOR_COVERING_LABELS] or objects
    floor = [o for o in solid if not _is_wall(o, walls)] or solid
    fx0, fx1, fz0, fz1 = _footprint(floor)
    sides = (fx0, fx1, fz0, fz1)
    for obj in solid:
        if obj in floor or not _is_wall(obj, walls):
            continue
        x, _, z = obj["transform"]["position"]
        wall = _wall_of_object_below(obj, floor, sides)
        if wall is None:
            distances = {
                "+x": abs(fx1 - x),
                "-x": abs(x - fx0),
                "+z": abs(fz1 - z),
                "-z": abs(z - fz0),
            }
            wall = min(distances, key=lambda k: (distances[k], k))
        obj.setdefault("attributes", {})["wall"] = wall

    lo_x, hi_x, lo_z, hi_z = _footprint(solid)
    dx, dz = -(lo_x + hi_x) / 2, -(lo_z + hi_z) / 2
    for obj in objects:
        p = obj["transform"]["position"]
        p[0], p[2] = _r(p[0] + dx), _r(p[2] + dz)
    lo_x, hi_x, lo_z, hi_z = lo_x + dx, hi_x + dx, lo_z + dz, hi_z + dz
    width = max(MIN_ROOM_M, hi_x - lo_x + 2 * ROOM_MARGIN_M)
    length = max(MIN_ROOM_M, hi_z - lo_z + 2 * ROOM_MARGIN_M)
    return {
        **{k: v for k, v in dims.items() if k not in ("width", "length", "height")},
        "width": _r(width),
        "length": _r(length),
        "height": CEILING_M,
        "source": "model_estimate",
    }


def _r(value: float) -> float:
    out = round(float(value), 4)
    return 0.0 if out == 0 else out


__all__ = [
    "ANCHOR_LABELS",
    "CEILING_M",
    "CLAMP_FACTOR",
    "IMPOSSIBLE_ONLY",
    "RANGE_OVERRIDES",
    "STANDARD_SIZE_LABELS",
    "apply_metric_scale",
    "make_metric_twin",
    "recentre",
]
