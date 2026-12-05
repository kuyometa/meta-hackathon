"""Merge per-photo twins into one metric twin (issue #105, ADR-0006).

Each photo is reconstructed on its own (backend #106: SAM 3.1 + SAM 3D →
``build_twin_objects`` → ``make_metric_twin``), so each view is a metric RoomSession in
**its own** room frame (y up, floor at y = 0). The views share the floor plane and the
metric scale, so one view maps onto another by a **floor-plane rigid transform**: a yaw
about +y plus an x/z translation.

Steps:

1. **Reference view:** the one with the most anchor objects (``ANCHOR_LABELS``); ties go
   to the first view in input order.
2. **Order:** the other views are merged one by one, always the view with the most
   candidate matches against the merged set so far (so C joins via A once A is in).
3. **Candidates:** an object pair with the same ``label`` and a compatible size: sorted
   footprint (width/depth) and height within ``SIZE_TOLERANCE`` (35%) of each other.
4. **Fit:** every pair of candidates (two different objects on each side) proposes a
   transform (2-point fit). Its inliers are the candidates that land within
   ``MATCH_DISTANCE_M`` (0.6 m), one-to-one, nearest first. The proposal with the most
   inliers wins (ties: the smaller summed distance). The transform is then refitted by
   least squares over all inliers (2D Kabsch). With **one** candidate only, the yaw is the
   multiple of 90° that keeps the merged footprint smallest (walls are axis-aligned in
   every view), and the translation puts that object on its match; reported as
   ``single_match``.
5. **Check:** ``residualM`` = RMS distance between matched centres after the fit. Above
   ``MAX_RESIDUAL_M`` (0.5 m) the merge **fails** (:class:`MergeError`) instead of
   producing a wrong room.
6. **De-duplicate:** a matched pair becomes one object. The copy from the view where it
   is most complete (the larger 2D box ``bbox2d`` × ``confidence``, else the larger
   volume) supplies size and mesh; the position is the mean of both.
7. **Room:** the room box, wall assignment and layout fix (wall mounting, floor snap,
   overlaps) run again on the merged set; openings from every view are moved into the
   merged frame, de-duplicated (same kind within ``MATCH_DISTANCE_M``) and put on their
   nearest wall.

Ids are re-assigned ``obj_01…`` (reference view first, then in merge order). Each object
records ``attributes.viewId`` (the view its mesh comes from) and, if merged,
``attributes.viewIds``. Deterministic, no I/O.
"""

from __future__ import annotations

import copy
import itertools
import math
from typing import Any, Dict, List, Mapping, Optional, Sequence, Tuple

from safetwin_sim.layout_fix import fix_layout, nearest_wall
from safetwin_sim.perception.metric_scale import ANCHOR_LABELS, _room_box

SIZE_TOLERANCE = 0.35
MATCH_DISTANCE_M = 0.6
MAX_RESIDUAL_M = 0.5

Transform = Tuple[float, float, float]  # yaw (rad), tx, tz: p' = R(yaw)·p + t


class MergeError(ValueError):
    """The views cannot be merged reliably (no shared object, or the fit is too poor)."""


# --- Public entry ------------------------------------------------------------------------


def merge_views(
    views: Sequence[Mapping[str, Any]],
    *,
    reference: Optional[str] = None,
) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    """Merge per-view twins. Returns ``(roomSession, report)``.

    Args:
        views: ``[{"viewId": "A", "roomSession": {...}}, ...]``; each session metric, in
            its own room frame (``make_metric_twin`` output).
        reference: force the reference view id (default: the most anchors).

    ``report`` = ``{"reference", "views": {viewId: {"method", "matches":
    [[viewObjectId, mergedObjectId]], "transform": {"yawDeg", "x", "z"}, "residualM"}},
    "warnings"}``.
    """
    if not views:
        raise MergeError("no views to merge")
    ids = [str(v["viewId"]) for v in views]
    if len(set(ids)) != len(ids):
        raise MergeError("view ids must be unique")
    sessions = {str(v["viewId"]): v["roomSession"] for v in views}
    ref = reference or max(ids, key=lambda vid: (_anchor_count(sessions[vid]), -ids.index(vid)))
    if ref not in sessions:
        raise MergeError(f"unknown reference view {ref!r}")

    merged: List[Dict[str, Any]] = []  # objects in the reference frame
    for obj in sessions[ref].get("objects", []):
        merged.append(_tag(obj, ref))
    openings = [dict(o, _view=ref) for o in sessions[ref].get("openings") or []]
    report: Dict[str, Any] = {
        "reference": ref,
        "views": {
            ref: {
                "method": "reference",
                "matches": [],
                "transform": {"yawDeg": 0.0, "x": 0.0, "z": 0.0},
                "residualM": 0.0,
            }
        },
        "warnings": [],
    }

    pending = [vid for vid in ids if vid != ref]
    while pending:
        vid = max(
            pending,
            key=lambda v: (len(_candidates(sessions[v].get("objects", []), merged)), -ids.index(v)),
        )
        pending.remove(vid)
        objects = sessions[vid].get("objects", [])
        transform, pairs, method = _fit(objects, merged)
        if transform is None:
            raise MergeError(f"view {vid!r} shares no object with the merged views")
        moved = [_apply(_tag(o, vid), transform) for o in objects]
        # Unambiguous candidates (the label occurs once in the view and once in the merged
        # set) must agree too, even if the fit left them out: that is what exposes a
        # stretched or wrong view instead of a silent one-object merge.
        checked = sorted(set(pairs) | set(_unique_candidates(objects, merged)))
        residual = _rms([(moved[i], merged[j]) for i, j in checked])
        entry = {
            "method": method,
            "matches": [],
            "transform": {
                "yawDeg": round(math.degrees(transform[0]), 2),
                "x": round(transform[1], 4),
                "z": round(transform[2], 4),
            },
            "residualM": round(residual, 4),
        }
        report["views"][vid] = entry
        if residual > MAX_RESIDUAL_M:
            raise MergeError(
                f"view {vid!r}: residual {residual:.2f} m > {MAX_RESIDUAL_M} m after the fit"
            )
        matched = dict(pairs)
        for i, obj in enumerate(moved):
            if i in matched:
                j = matched[i]
                merged[j] = _merge_pair(merged[j], obj)
                entry["matches"].append([str(objects[i]["id"]), j])
            else:
                merged.append(obj)
        for opening in sessions[vid].get("openings") or []:
            openings.append(dict(_apply_opening(opening, transform), _view=vid))

    # Final ids, then the matches in the report point at them.
    for k, obj in enumerate(merged):
        obj["id"] = f"obj_{k + 1:02d}"
    for entry in report["views"].values():
        entry["matches"] = [[a, merged[j]["id"]] for a, j in entry["matches"]]

    session = _assemble(sessions[ref], merged, openings, report["warnings"])
    return session, report


# --- Matching and fitting ----------------------------------------------------------------


def _candidates(objects: Sequence[Mapping[str, Any]], merged: Sequence[Mapping[str, Any]]):
    out = []
    for i, a in enumerate(objects):
        for j, b in enumerate(merged):
            if a.get("label") == b.get("label") and _similar_size(a, b):
                out.append((i, j))
    return out


def _unique_candidates(objects, merged):
    def counts(items):
        out: Dict[str, int] = {}
        for o in items:
            out[str(o.get("label"))] = out.get(str(o.get("label")), 0) + 1
        return out

    cv, cm = counts(objects), counts(merged)
    return [
        (i, j)
        for i, j in _candidates(objects, merged)
        if cv[str(objects[i].get("label"))] == 1 and cm[str(merged[j].get("label"))] == 1
    ]


def _similar_size(a: Mapping[str, Any], b: Mapping[str, Any]) -> bool:
    da, db = a["dimensionsM"], b["dimensionsM"]
    fa = sorted((float(da["width"]), float(da["depth"])))
    fb = sorted((float(db["width"]), float(db["depth"])))
    pairs = list(zip(fa, fb)) + [(float(da["height"]), float(db["height"]))]
    return all(abs(x - y) <= SIZE_TOLERANCE * max(x, y) for x, y in pairs if max(x, y) > 0.05)


def _fit(objects, merged):
    cands = _candidates(objects, merged)
    if not cands:
        return None, [], None
    src = [_xz(o) for o in objects]
    dst = [_xz(o) for o in merged]

    if len({i for i, _ in cands}) < 2 or len({j for _, j in cands}) < 2:
        i, j = cands[0]
        best = None
        for quarter in range(4):
            yaw = quarter * math.pi / 2
            sx, sz = _rotate(src[i], yaw)
            t = (yaw, dst[j][0] - sx, dst[j][1] - sz)
            area = _union_area([_apply(o, t) for o in objects], merged)
            if best is None or area < best[0] - 1e-9:
                best = (area, t)
        return best[1], [(i, j)], "single_match"

    best_key, best_pairs = None, []
    for (i1, j1), (i2, j2) in itertools.combinations(cands, 2):
        if i1 == i2 or j1 == j2:
            continue
        t = _two_point(src[i1], src[i2], dst[j1], dst[j2])
        if t is None:
            continue
        pairs, total = _inliers(cands, src, dst, t)
        key = (len(pairs), -total)
        if best_key is None or key > best_key:
            best_key, best_pairs = key, pairs
    if len(best_pairs) < 2:
        i, j = cands[0]
        return (0.0, dst[j][0] - src[i][0], dst[j][1] - src[i][1]), [(i, j)], "single_match"
    t = _least_squares([src[i] for i, _ in best_pairs], [dst[j] for _, j in best_pairs])
    pairs, _ = _inliers(cands, src, dst, t)
    if len(pairs) >= 2:
        t = _least_squares([src[i] for i, _ in pairs], [dst[j] for _, j in pairs])
    return t, sorted(pairs), "least_squares"


def _inliers(cands, src, dst, t):
    scored = []
    for i, j in cands:
        p = _rotate(src[i], t[0])
        d = math.hypot(p[0] + t[1] - dst[j][0], p[1] + t[2] - dst[j][1])
        if d <= MATCH_DISTANCE_M:
            scored.append((d, i, j))
    used_i, used_j, pairs, total = set(), set(), [], 0.0
    for d, i, j in sorted(scored):
        if i in used_i or j in used_j:
            continue
        used_i.add(i)
        used_j.add(j)
        pairs.append((i, j))
        total += d
    return pairs, total


def _two_point(a1, a2, b1, b2) -> Optional[Transform]:
    va = (a2[0] - a1[0], a2[1] - a1[1])
    vb = (b2[0] - b1[0], b2[1] - b1[1])
    if math.hypot(*va) < 0.2 or math.hypot(*vb) < 0.2:
        return None
    yaw = _angle(vb) - _angle(va)
    p = _rotate(a1, yaw)
    return (yaw, b1[0] - p[0], b1[1] - p[1])


def _least_squares(src: Sequence[Tuple[float, float]], dst: Sequence[Tuple[float, float]]):
    """2D Kabsch: the rotation about +y and translation minimising Σ|R·s + t − d|²."""
    n = len(src)
    cs = (sum(p[0] for p in src) / n, sum(p[1] for p in src) / n)
    cd = (sum(p[0] for p in dst) / n, sum(p[1] for p in dst) / n)
    # In (x, z) with p' = R(yaw)·p, R(yaw) = [[cos, sin], [−sin, cos]] (rotation about +y).
    num = den = 0.0
    for (sx, sz), (dx, dz) in zip(src, dst):
        ax, az = sx - cs[0], sz - cs[1]
        bx, bz = dx - cd[0], dz - cd[1]
        den += ax * bx + az * bz
        num += az * bx - ax * bz
    yaw = math.atan2(num, den)
    r = _rotate(cs, yaw)
    return (yaw, cd[0] - r[0], cd[1] - r[1])


# --- Geometry ----------------------------------------------------------------------------


def _rotate(p: Tuple[float, float], yaw: float) -> Tuple[float, float]:
    """Rotate (x, z) about +y by ``yaw`` (contracts: x' = x cos + z sin, z' = −x sin + z cos)."""
    c, s = math.cos(yaw), math.sin(yaw)
    return (p[0] * c + p[1] * s, -p[0] * s + p[1] * c)


def _angle(v: Tuple[float, float]) -> float:
    """Angle such that _rotate((1, 0), angle) points along v: atan2(−z, x)."""
    return math.atan2(-v[1], v[0])


def _xz(obj: Mapping[str, Any]) -> Tuple[float, float]:
    p = obj["transform"]["position"]
    return float(p[0]), float(p[2])


def _apply(obj: Dict[str, Any], t: Transform) -> Dict[str, Any]:
    out = copy.deepcopy(obj)
    x, z = _rotate(_xz(obj), t[0])
    pos = out["transform"]["position"]
    pos[0], pos[2] = _r(x + t[1]), _r(z + t[2])
    rot = [float(v) for v in out["transform"].get("rotation", (0.0, 0.0, 0.0))]
    rot[1] = _r(_wrap(rot[1] + t[0]))
    out["transform"]["rotation"] = rot
    return out


def _apply_opening(opening: Mapping[str, Any], t: Transform) -> Dict[str, Any]:
    out = dict(opening)
    p = list(opening["position"])
    x, z = _rotate((float(p[0]), float(p[2])), t[0])
    out["position"] = [_r(x + t[1]), float(p[1]), _r(z + t[2])]
    return out


def _rms(pairs) -> float:
    if not pairs:
        return 0.0
    total = sum((_xz(a)[0] - _xz(b)[0]) ** 2 + (_xz(a)[1] - _xz(b)[1]) ** 2 for a, b in pairs)
    return math.sqrt(total / len(pairs))


def _union_area(objects, merged) -> float:
    xs, zs = [], []
    for obj in list(objects) + list(merged):
        x, z = _xz(obj)
        d = obj["dimensionsM"]
        r = max(float(d["width"]), float(d["depth"])) / 2
        xs += [x - r, x + r]
        zs += [z - r, z + r]
    return (max(xs) - min(xs)) * (max(zs) - min(zs))


# --- Merging -----------------------------------------------------------------------------


def _tag(obj: Mapping[str, Any], view_id: str) -> Dict[str, Any]:
    out = copy.deepcopy(dict(obj))
    out.setdefault("attributes", {})["viewId"] = view_id
    out.setdefault("transform", {}).setdefault("rotation", [0.0, 0.0, 0.0])
    return out


def _completeness(obj: Mapping[str, Any]) -> float:
    box = obj.get("bbox2d") or {}
    area = float(box.get("width") or 0) * float(box.get("height") or 0)
    if area > 0:
        return area * float(obj.get("confidence") or 1.0)
    d = obj["dimensionsM"]
    return 1e-6 * float(d["width"]) * float(d["height"]) * float(d["depth"])


def _merge_pair(kept: Dict[str, Any], other: Dict[str, Any]) -> Dict[str, Any]:
    a, b = (kept, other) if _completeness(kept) >= _completeness(other) else (other, kept)
    out = copy.deepcopy(a)
    pa, pb = kept["transform"]["position"], other["transform"]["position"]
    out["transform"]["position"] = [_r((pa[k] + pb[k]) / 2) for k in range(3)]
    views = sorted(
        set(kept["attributes"].get("viewIds") or [kept["attributes"]["viewId"]])
        | set(other["attributes"].get("viewIds") or [other["attributes"]["viewId"]])
    )
    out["attributes"]["viewIds"] = views
    return out


def _assemble(ref_session, merged, openings, warnings) -> Dict[str, Any]:
    session = copy.deepcopy(dict(ref_session))
    room = copy.deepcopy(dict(session.get("room") or {}))
    before = [list(o["transform"]["position"]) for o in merged]
    dims = _room_box(merged, room.get("dimensionsM") or {})
    shift = (
        (merged[0]["transform"]["position"][0] - before[0][0]) if merged else 0.0,
        (merged[0]["transform"]["position"][2] - before[0][2]) if merged else 0.0,
    )
    room["dimensionsM"] = dims
    layout = fix_layout(merged, dims, ceiling_m=dims["height"])
    warnings.extend(layout["warnings"])

    placed: List[Dict[str, Any]] = []
    raw: List[Tuple[str, float, float]] = []  # kind, x, z before the wall snap (dedup)
    for opening in sorted(
        openings, key=lambda o: (o["_view"] != openings[0]["_view"], str(o["id"]))
    ):
        o = {k: v for k, v in opening.items() if k != "_view"}
        p = o["position"]
        p = [p[0] + shift[0], p[1], p[2] + shift[1]]
        if any(
            kind == o["kind"] and math.hypot(x - p[0], z - p[2]) <= MATCH_DISTANCE_M
            for kind, x, z in raw
        ):
            continue
        raw.append((o["kind"], p[0], p[2]))
        wall = nearest_wall(p[0], p[2], dims["width"], dims["length"])
        if wall[1] == "x":
            p[0] = (1 if wall[0] == "+" else -1) * dims["width"] / 2
        else:
            p[2] = (1 if wall[0] == "+" else -1) * dims["length"] / 2
        o["position"] = [_r(v) for v in p]
        o["id"] = _opening_id(o["kind"], placed)
        placed.append(o)

    session.update({"room": room, "objects": layout["objects"], "openings": placed})
    return session


def _opening_id(kind: str, placed: Sequence[Mapping[str, Any]]) -> str:
    n = 1 + sum(1 for o in placed if o["kind"] == kind)
    return f"{kind}_{n:02d}"


def _anchor_count(session: Mapping[str, Any]) -> int:
    return sum(1 for o in session.get("objects", []) if o.get("label") in ANCHOR_LABELS)


def _wrap(angle: float) -> float:
    return math.atan2(math.sin(angle), math.cos(angle))


def _r(value: float) -> float:
    out = round(float(value), 4)
    return 0.0 if out == 0 else out


__all__ = ["MAX_RESIDUAL_M", "MergeError", "merge_views"]
