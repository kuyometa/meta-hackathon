"""fal SAM 3D Objects output → twin objects in the room frame (issue #32, ADR-0003).

Input per object (the backend extracts it from ``fal-ai/sam-3/3d-objects`` metadata and
from the GLB via :func:`safetwin_sim.perception.glb.local_bounds`):
``{"label", "translation", "scale", "rotation", "boundsLocal": {"min", "max"}}``.

**Frames and convention** (stated in simulation/README.md and tested):

* fal camera frame for ``translation``: +x = photo-left, +y = up, +z = away from the
  camera, meters. The per-object ``rotation`` is already **baked into the GLB**, so it is
  not applied.
* **The GLB's own axes are turned 180° about y against that frame** (#103): its +z points
  toward the camera, +x to photo-right (the glTF/OpenGL camera convention). Evidence:
  in all four demo meshes with a clear back (bed headboard, office chair, armchair,
  bookshelf back panel) the tall end is at GLB −z, i.e. away from the camera, as in the
  photo. A GLB vertex ``v`` therefore sits at ``translation + R180·(scale ⊙ v)`` in the
  camera frame, and at ``R180·translation + scale ⊙ v`` in the room frame: **the mesh needs
  no rotation**. (Until #103 the mesh was turned once more, which showed every object
  back to front.)
* Room frame (contracts/README.md): y up, origin at the floor centre. The mapping is a
  **180° rotation about y** (camera ``(x, y, z)`` → ``(−x, y, −z)``), so room +z points
  toward the camera and objects face +z (their front, toward the viewer). Photo-left
  becomes room −x, and the farthest object from the camera has the lowest room z.
  This is followed by a translation that puts the floor at y = 0 and centres the objects'
  footprint at x = z = 0.
* Floor level: the lowest bottom among **floor-standing** objects (labels not in
  ``WALL_LABELS``). Wall objects keep their height above that floor.
* Each object is axis-aligned in the room (``rotation [0, 0, 0]``), and its
  ``dimensionsM`` are the scaled GLB bounds: width = x, height = y, depth = z. The
  ``dimensionsM.confidence`` is ``None``: SAM 3D gives no metric-scale guarantee, so the
  user confirms the dimensions in the twin editor (spec §8).

Snapping floor objects to y = 0 and pushing overlaps apart is the layout-fix step (#33),
not this module.
"""

from __future__ import annotations

import math
from typing import Any, Dict, Iterable, List, Mapping, Optional, Sequence, Tuple

from safetwin_sim.layout_fix import WALL_LABELS as _LAYOUT_WALL_LABELS

Vec3 = Tuple[float, float, float]

WALL_LABELS = _LAYOUT_WALL_LABELS
"""Default labels treated as wall-mounted: the layout fix's set (#33 + #78), so wall items
such as the air conditioner don't define the floor level."""

ROOM_MARGIN_M = 0.3
"""Clearance added around the objects' extent for the estimated room size."""

ROOT_ROTATION_Y180 = (0.0, 1.0, 0.0, 0.0)
"""glTF quaternion [x, y, z, w] for 180° about +y (camera frame → room frame, positions)."""
ROOT_ROTATION_MESH = (0.0, 0.0, 0.0, 1.0)
"""The GLB root rotation: identity, because the mesh axes already match the room (#103)."""

CATEGORY_BY_LABEL = {
    "sofa": "furniture",
    "couch": "furniture",
    "armchair": "furniture",
    "chair": "furniture",
    "table": "furniture",
    "coffee_table": "furniture",
    "tv_cabinet": "furniture",
    "tv_stand": "furniture",
    "cabinet": "furniture",
    "shelf": "furniture",
    "bookshelf": "furniture",
    "dresser": "furniture",
    "wardrobe": "furniture",
    "bed": "furniture",
    "television": "appliance",
    "tv": "appliance",
    "potted_plant": "decor",
    "plant": "decor",
    "lamp": "electrical",
    "socket": "electrical",
    "curtain": "textile",
    "rug": "textile",
}


def machine_label(phrase: str) -> str:
    """``"coffee table"`` → ``"coffee_table"``."""
    return "_".join(phrase.strip().lower().replace("-", " ").split())


def build_twin_objects(
    entries: Sequence[Mapping[str, Any]],
    detections: Optional[Sequence[Optional[Mapping[str, Any]]]] = None,
    *,
    wall_labels: Iterable[str] = WALL_LABELS,
) -> Dict[str, Any]:
    """Place SAM 3D objects in the room frame.

    Args:
        entries: SAM 3D objects in fal ``object_index`` order (see module docstring).
        detections: optional SAM 3 detections aligned with ``entries`` (same index),
            used for ``confidence`` and ``bbox2d``.
        wall_labels: machine labels treated as wall-mounted.

    Returns:
        ``{"room": {"dimensionsM": {...}}, "objects": [Object, ...],
        "glbRoots": {objectId: {"translation", "rotation", "scale"}}, "warnings": [...]}``.
        ``glbRoots`` is the root-node transform that puts each GLB in its object frame
        (:func:`safetwin_sim.perception.glb.normalize_glb`).
    """
    if not entries:
        raise ValueError("no SAM 3D objects to place")
    walls = {machine_label(w) for w in wall_labels}
    boxes = [_room_box(e) for e in entries]  # room orientation, before the offset
    labels = [machine_label(str(e.get("label", "object"))) for e in entries]

    floor_bottoms = [lo[1] for (lo, _), label in zip(boxes, labels) if label not in walls]
    warnings: List[str] = []
    if not floor_bottoms:
        warnings.append("No floor-standing object found; floor set at the lowest object.")
        floor_bottoms = [lo[1] for lo, _ in boxes]
    floor = min(floor_bottoms)

    xs = [v for lo, hi in boxes for v in (lo[0], hi[0])]
    zs = [v for lo, hi in boxes for v in (lo[2], hi[2])]
    cx, cz = (min(xs) + max(xs)) / 2, (min(zs) + max(zs)) / 2
    offset = (-cx, -floor, -cz)

    objects, roots = [], {}
    tops = []
    for i, (entry, (lo, hi), label) in enumerate(zip(entries, boxes, labels)):
        object_id = f"obj_{i + 1:02d}"
        room_lo = tuple(lo[k] + offset[k] for k in range(3))
        room_hi = tuple(hi[k] + offset[k] for k in range(3))
        position = (
            (room_lo[0] + room_hi[0]) / 2,
            room_lo[1],
            (room_lo[2] + room_hi[2]) / 2,
        )
        size = tuple(h - low for h, low in zip(room_hi, room_lo))
        tops.append(room_hi[1])
        detection = detections[i] if detections and i < len(detections) else None
        wall = label in walls
        objects.append(
            {
                "id": object_id,
                "label": label,
                "displayName": str(entry.get("label", label)).strip().capitalize(),
                "category": CATEGORY_BY_LABEL.get(label, "other"),
                "source": "sam3",
                "confidence": (detection or {}).get("confidence"),
                "bbox2d": (detection or {}).get("bbox2d"),
                "transform": {
                    "position": _round3(position),
                    "rotation": [0.0, 0.0, 0.0],
                    "scale": [1.0, 1.0, 1.0],
                },
                "dimensionsM": {
                    "width": round(size[0], 4),
                    "height": round(size[1], 4),
                    "depth": round(size[2], 4),
                    "source": "model_estimate",
                    "confidence": None,
                },
                "physics": {"massKg": None, "anchored": "unknown", "mobility": "static"},
                "attributes": {
                    "mount": "wall" if wall else "floor",
                    "heightFromFloorM": round(max(position[1], 0.0), 4),
                },
                "asset": {"kind": "sam3d", "url": None},
            }
        )
        # Object-frame point = R180·t + s⊙v + offset − position (the mesh is not turned)
        t = _vec3(entry["translation"], "translation")
        roots[object_id] = {
            "translation": _round6(
                (
                    -t[0] + offset[0] - position[0],
                    t[1] + offset[1] - position[1],
                    -t[2] + offset[2] - position[2],
                )
            ),
            "rotation": list(ROOT_ROTATION_MESH),
            "scale": _round6(_scale(entry)),
        }

    half_x = (max(xs) - min(xs)) / 2 + ROOM_MARGIN_M
    half_z = (max(zs) - min(zs)) / 2 + ROOM_MARGIN_M
    room = {
        "dimensionsM": {
            "width": round(2 * half_x, 3),
            "length": round(2 * half_z, 3),
            "height": round(max(tops) + ROOM_MARGIN_M, 3),
            "source": "model_estimate",
        }
    }
    return {"room": room, "objects": objects, "glbRoots": roots, "warnings": warnings}


def _room_box(entry: Mapping[str, Any]) -> Tuple[Vec3, Vec3]:
    """AABB of ``R180·t + s⊙v`` over the GLB bounds (room orientation, no offset)."""
    t = _vec3(entry["translation"], "translation")
    t = (-t[0], t[1], -t[2])
    s = _scale(entry)
    bounds = entry["boundsLocal"]
    bmin, bmax = _vec3(bounds["min"], "boundsLocal.min"), _vec3(bounds["max"], "boundsLocal.max")
    lo = tuple(t[k] + s[k] * bmin[k] for k in range(3))
    hi = tuple(t[k] + s[k] * bmax[k] for k in range(3))
    if any(h <= low for h, low in zip(hi, lo)):
        raise ValueError(f"empty bounds for {entry.get('label')!r}")
    return lo, hi  # type: ignore[return-value]


def _scale(entry: Mapping[str, Any]) -> Vec3:
    scale = entry.get("scale", (1.0, 1.0, 1.0))
    if isinstance(scale, (int, float)):
        scale = (scale, scale, scale)
    s = _vec3(scale, "scale")
    if any(v <= 0 for v in s):
        raise ValueError(f"scale must be positive, got {scale!r}")
    return s


def _vec3(value: Any, name: str) -> Vec3:
    if not isinstance(value, (list, tuple)) or len(value) != 3:
        raise ValueError(f"{name} must be [x, y, z], got {value!r}")
    return (float(value[0]), float(value[1]), float(value[2]))


def _round3(v: Sequence[float]) -> List[float]:
    return [round(x, 3) + 0.0 for x in v]


def _round6(v: Sequence[float]) -> List[float]:
    return [round(x, 6) + 0.0 for x in v]


# --- Orientation (#78, ADR-0005) ---------------------------------------------------------

YAW_SNAP_DEG = 20.0


def yaw_from_rotation(rotation_xyzw: Sequence[float]) -> float:
    """Room-frame yaw (radians, about +y) of a SAM 3D camera-frame rotation [x, y, z, w].

    The object's front (local +z) is rotated into the camera frame and mapped to the room
    frame by the 180° turn about y (camera (x, y, z) → room (−x, y, −z)); the yaw is
    the heading of that front: ``atan2(front_x, front_z)``, so yaw 0 faces room +z.
    Tilt (pitch, roll) is ignored: furniture stands upright.
    """
    x, y, z, w = (float(v) for v in _flat(rotation_xyzw, 4))
    norm = (x * x + y * y + z * z + w * w) ** 0.5 or 1.0
    x, y, z, w = x / norm, y / norm, z / norm, w / norm
    fx = 2 * (x * z + w * y)  # R·(0, 0, 1), first and third components
    fz = 1 - 2 * (x * x + y * y)
    return _wrap(math.atan2(-fx, -fz))


def snap_yaw_to_wall(
    yaw: float,
    position: Sequence[float],
    room_dimensions: Mapping[str, Any],
    *,
    tolerance_deg: float = YAW_SNAP_DEG,
) -> float:
    """Snap ``yaw`` so the object's back faces its nearest wall, if within the tolerance."""
    from safetwin_sim.layout_fix import FACING_YAW, nearest_wall

    wall = nearest_wall(
        float(position[0]),
        float(position[2]),
        float(room_dimensions["width"]),
        float(room_dimensions["length"]),
    )
    target = FACING_YAW[wall]
    if abs(_wrap(yaw - target)) <= math.radians(tolerance_deg):
        return _wrap(target)
    return _wrap(yaw)


def _wrap(angle: float) -> float:
    """Wrap to (−π, π]; −π becomes π so the output is unique."""
    out = math.atan2(math.sin(angle), math.cos(angle))
    out = math.pi if abs(out + math.pi) < 1e-12 else out
    return 0.0 if abs(out) < 1e-12 else round(out, 6)


def _flat(value: Any, n: int) -> List[float]:
    """Accept ``[a, b, …]`` or fal's batch form ``[[a, b, …]]``."""
    if isinstance(value, (list, tuple)) and len(value) == 1 and isinstance(value[0], (list, tuple)):
        value = value[0]
    if not isinstance(value, (list, tuple)) or len(value) != n:
        raise ValueError(f"expected {n} numbers, got {value!r}")
    return [float(v) for v in value]
