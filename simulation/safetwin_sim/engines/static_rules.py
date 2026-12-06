"""Child Safety ``static_rules`` engine (issue #166, contract #165).

Rule checks on the confirmed room only: nothing is simulated, so ``events`` is empty and
every hazard is a ``finding`` with ``evidence: rule_check``. Deterministic, no I/O.

Room frame (contracts/README.md): y up, metres, ``position`` = base-footprint centre,
``dimensionsM`` width along local x, depth along local z, ``rotation[1]`` the yaw.

Rules, in this order (findings keep object order within a rule):

1. ``tall_furniture_unanchored`` (high). A floor-standing object at least
   ``TALL_FURNITURE_M`` (1.2 m) tall that is not anchored. ``physics.anchored`` ``unknown``
   counts as not anchored (object schema); an ``anchor_assumed`` intervention anchors it.
2. ``object_on_tall_furniture`` (medium). An object resting on top of a tall (≥ 1.2 m)
   floor-standing object: ``attributes.supportedBy`` names it, or the object's base is
   within ``TOP_TOLERANCE_M`` (0.15 m) of its top and the object's centre is over its
   footprint.
3. ``climbable_near_window`` (medium). A floor-standing object at most ``CLIMBABLE_MAX_M``
   (1.0 m) tall whose footprint is within ``WINDOW_DISTANCE_M`` (0.5 m) of the window wall
   and overlaps the window's span along that wall. The window is a ``window`` opening, else
   the curtain (its ``attributes.wall``, else the nearest wall); its span is the opening's
   ``widthM`` or the curtain's width.

"Floor-standing": not wall-mounted (``layout_fix._is_wall``), not a floor covering, base at
the floor (y ≤ ``FLOOR_TOLERANCE_M``). Objects with a ``move_object`` intervention are left
out of every rule (the user moved them away). The child's age (``profile.childAgeYears``)
is required by the module but the beta thresholds do not depend on it yet.

Thresholds are the contract's (#165), a prevention-awareness heuristic, not a measured
standard.
"""

from __future__ import annotations

import hashlib
import json
import math
from typing import Any, Dict, List, Mapping, Optional, Sequence, Tuple

from safetwin_sim.layout_fix import FLOOR_COVERING_LABELS, WALL_LABELS, _is_wall

ENGINE_ID = "static_rules"
TALL_FURNITURE_M = 1.2
TOP_TOLERANCE_M = 0.15
CLIMBABLE_MAX_M = 1.0
WINDOW_DISTANCE_M = 0.5
FLOOR_TOLERANCE_M = 0.05

LIMITATIONS = (
    "Rule checks on the confirmed room only; nothing is simulated.",
    "Sizes, positions and anchoring are estimates confirmed by the user; unknown anchoring "
    "is treated as not anchored.",
    "Sockets, cords, sharp edges and small objects are not in the room data, so they are "
    "not checked.",
    "The window position is taken from the curtain.",
)
SHORT_NAMES = {"bookshelf": "shelf"}
"""How the "pulls on the …" sentence names a supporter."""


def run_static_rules(
    room_session: Mapping[str, Any],
    profile: Optional[Mapping[str, Any]],
    interventions: Sequence[Mapping[str, Any]] = (),
    *,
    module_id: str = "child_safety",
) -> Dict[str, Any]:
    """Return a ``ModuleRunResult`` dict for the Child Safety rules."""
    interventions = [dict(i) for i in interventions]
    anchored = {i.get("objectId") for i in interventions if i.get("type") == "anchor_assumed"}
    moved = {i.get("objectId") for i in interventions if i.get("type") == "move_object"}
    objects = [o for o in room_session.get("objects", []) if o.get("id") not in moved]
    floor = [o for o in objects if _floor_standing(o)]
    tall = [o for o in floor if _height(o) >= TALL_FURNITURE_M]

    findings: List[Dict[str, Any]] = []
    for obj in tall:
        if obj["id"] in anchored or (obj.get("physics") or {}).get("anchored") == "yes":
            continue
        findings.append(
            _finding(
                obj,
                "tall_furniture_unanchored",
                "high",
                f"The {_name(obj)} is {_height(obj):.2f} m tall and not anchored. A child "
                "pulling on it or climbing it can tip it over.",
            )
        )
    for obj in objects:
        sup = _supporter(obj, tall)
        if sup is None:
            continue
        top = float(sup["transform"]["position"][1]) + _height(sup)
        short = SHORT_NAMES.get(str(sup.get("label")), _name(sup))
        findings.append(
            _finding(
                obj,
                "object_on_tall_furniture",
                "medium",
                f"The {_name(obj)} sits on top of the {_name(sup)} at {top:.2f} m. It can "
                f"fall if a child pulls on the {short}.",
            )
        )
    window = _window(room_session)
    if window is not None:
        for obj in floor:
            if _height(obj) <= CLIMBABLE_MAX_M and _near_window(obj, window):
                findings.append(
                    _finding(
                        obj,
                        "climbable_near_window",
                        "medium",
                        f"The {_name(obj)} stands next to the window wall. A child can climb "
                        "on it to reach the window.",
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


# --- Rules ------------------------------------------------------------------------------


def _floor_standing(obj: Mapping[str, Any]) -> bool:
    label = str(obj.get("label", ""))
    if label in FLOOR_COVERING_LABELS or _is_wall(obj, set(WALL_LABELS)):
        return False
    return float(obj["transform"]["position"][1]) <= FLOOR_TOLERANCE_M


def _supporter(obj: Mapping[str, Any], tall: Sequence[Mapping[str, Any]]):
    by_id = {o["id"]: o for o in tall}
    named = (obj.get("attributes") or {}).get("supportedBy")
    if named is not None:
        return by_id.get(named)
    x, y, z = (float(v) for v in obj["transform"]["position"])
    for sup in tall:
        if sup is obj:
            continue
        top = float(sup["transform"]["position"][1]) + _height(sup)
        lo_x, hi_x, lo_z, hi_z = _footprint(sup)
        if abs(y - top) <= TOP_TOLERANCE_M and lo_x <= x <= hi_x and lo_z <= z <= hi_z:
            return sup
    return None


def _window(room: Mapping[str, Any]) -> Optional[Tuple[str, float, float, float]]:
    """``(wall, wall coordinate, span low, span high)`` of the window, or ``None``."""
    dims = room.get("room", {}).get("dimensionsM") or {}
    half_w, half_l = float(dims.get("width", 0)) / 2, float(dims.get("length", 0)) / 2
    planes = {"+x": half_w, "-x": -half_w, "+z": half_l, "-z": -half_l}
    for opening in room.get("openings") or []:
        if opening.get("kind") == "window":
            x, _, z = (float(v) for v in opening["position"])
            wall = _nearest_wall(x, z, half_w, half_l)
            centre, half = (z if wall[1] == "x" else x), float(opening.get("widthM", 0)) / 2
            return wall, planes[wall], centre - half, centre + half
    for obj in room.get("objects") or []:
        if obj.get("label") == "curtain":
            x, _, z = (float(v) for v in obj["transform"]["position"])
            wall = (obj.get("attributes") or {}).get("wall")
            if wall not in planes:
                wall = _nearest_wall(x, z, half_w, half_l)
            lo_x, hi_x, lo_z, hi_z = _footprint(obj)
            lo, hi = (lo_z, hi_z) if wall[1] == "x" else (lo_x, hi_x)
            return wall, planes[wall], lo, hi
    return None


def _near_window(obj: Mapping[str, Any], window: Tuple[str, float, float, float]) -> bool:
    wall, plane, lo, hi = window
    lo_x, hi_x, lo_z, hi_z = _footprint(obj)
    if wall[1] == "x":
        distance = plane - hi_x if wall[0] == "+" else lo_x - plane
        span = (lo_z, hi_z)
    else:
        distance = plane - hi_z if wall[0] == "+" else lo_z - plane
        span = (lo_x, hi_x)
    return distance <= WINDOW_DISTANCE_M and span[0] < hi and span[1] > lo


def _nearest_wall(x: float, z: float, half_w: float, half_l: float) -> str:
    d = {"+x": half_w - x, "-x": x + half_w, "+z": half_l - z, "-z": z + half_l}
    return min(d, key=lambda k: (d[k], k))


# --- Helpers ----------------------------------------------------------------------------


def _footprint(obj: Mapping[str, Any]) -> Tuple[float, float, float, float]:
    x, _, z = (float(v) for v in obj["transform"]["position"])
    dims = obj["dimensionsM"]
    yaw = float((obj["transform"].get("rotation") or (0, 0, 0))[1])
    c, s = abs(math.cos(yaw)), abs(math.sin(yaw))
    w, d = float(dims["width"]), float(dims["depth"])
    hx, hz = (w * c + d * s) / 2, (w * s + d * c) / 2
    return x - hx, x + hx, z - hz, z + hz


def _height(obj: Mapping[str, Any]) -> float:
    return float(obj["dimensionsM"]["height"])


def _name(obj: Mapping[str, Any]) -> str:
    return str(obj.get("label", "object")).replace("_", " ")


def _finding(obj, rule: str, severity: str, detail: str) -> Dict[str, Any]:
    return {
        "objectId": obj["id"],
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
