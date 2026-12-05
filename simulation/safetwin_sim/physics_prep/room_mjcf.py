"""One MuJoCo scene for the whole room (issue #54), consumed by ``physics_mujoco`` (#55).

Layout, all in the room frame (contracts/README.md: metres, y up, origin at the floor
centre, x across the room width, z along its length), ``gravity = (0, -g, 0)``:

* **Floor body** ``floor`` on two slide joints ``floor_x`` / ``floor_z``. The engine sets
  their position and velocity every step to the scenario motion (same drive as the
  #52 shake table). It carries the floor plate (top at y = 0) and the **walls**, which
  move with it.
* **Walls:** four boxes ``WALL_THICKNESS_M`` thick, just outside the room, full room
  height. A **door** (floor-level opening) leaves a gap of its width up to its height,
  with a lintel above. Windows stay solid (objects don't leave through them here).
* **Objects:** one body per object, named by its ``id``. **The body frame is the
  object's base-footprint centre** with the object's rotation, i.e. exactly
  ``Object.transform``, so a body pose is directly the ``poses.v2`` pose (#66 rule 1).
  The COM is the ``<inertial pos>`` offset. Free objects get a ``freejoint``; anchored
  ones (``physics.anchored == "yes"`` or ``anchored_ids``) are children of the floor
  body without a joint, i.e. welded to the building.
* **Collision:** one mesh geom per CoACD hull, or one box geom (fallback).
* Contact ``solref`` and the heavy kinematic floor come from the #52 box test.

The output text is deterministic: the same prepared room gives the same MJCF string.
"""

from __future__ import annotations

from typing import Any, Iterable, List, Mapping, Sequence

from safetwin_sim.engines.physics_mujoco.shake_table import (
    CONTACT_SOLREF,
    FLOOR_MASS_KG,
    FLOOR_THICKNESS_M,
    TIMESTEP_S,
    G,
)
from safetwin_sim.engines.physics_shake import FLOOR_LEVEL_TOLERANCE_M
from safetwin_sim.physics_prep.prepare import PreparedObject

WALL_THICKNESS_M = 0.1
FLOOR_MARGIN_M = 1.0
"""The floor plate extends this far beyond the walls (objects can't fall off it)."""


def _f(value: float) -> str:
    text = f"{float(value):.6g}"
    return "0" if text in ("-0", "0") else text


def _v(values: Iterable[float]) -> str:
    return " ".join(_f(v) for v in values)


def build_room_mjcf(
    room_session: Mapping[str, Any],
    objects: Sequence[PreparedObject],
    *,
    timestep: float = TIMESTEP_S,
    solref: Sequence[float] = CONTACT_SOLREF,
) -> str:
    dims = room_session["room"]["dimensionsM"]
    width, length, height = float(dims["width"]), float(dims["length"]), float(dims["height"])
    objects = sorted(objects, key=lambda o: o.object_id)

    assets: List[str] = []
    for obj in objects:
        if obj.collision.method == "coacd":
            for k, (verts, faces) in enumerate(obj.collision.hulls):
                assets.append(
                    f'    <mesh name="{obj.object_id}_hull{k}" '
                    f'vertex="{_v(c for v in verts for c in v)}" '
                    f'face="{" ".join(str(i) for f in faces for i in f)}"/>'
                )

    plate = (width / 2 + FLOOR_MARGIN_M, FLOOR_THICKNESS_M / 2, length / 2 + FLOOR_MARGIN_M)
    floor_geoms = [
        f'      <geom name="floor_plate" type="box" size="{_v(plate)}" '
        f'pos="{_v((0, -FLOOR_THICKNESS_M / 2, 0))}"/>'
    ]
    floor_geoms += _walls(width, length, height, room_session.get("openings") or [])

    welded = [o for o in objects if o.anchored]
    free = [o for o in objects if not o.anchored]

    lines = [
        '<mujoco model="safetwin_room">',
        '  <compiler angle="radian" inertiafromgeom="false"/>',
        f'  <option timestep="{_f(timestep)}" gravity="0 {_f(-G)} 0"/>',
        "  <default>",
        f'    <geom solref="{_v(solref)}" condim="3"/>',
        "  </default>",
    ]
    if assets:
        lines += ["  <asset>", *assets, "  </asset>"]
    lines += [
        "  <worldbody>",
        '    <body name="floor" pos="0 0 0">',
        f'      <inertial pos="0 0 0" mass="{_f(FLOOR_MASS_KG)}" diaginertia="1e6 1e6 1e6"/>',
        '      <joint name="floor_x" type="slide" axis="1 0 0" damping="0"/>',
        '      <joint name="floor_z" type="slide" axis="0 0 1" damping="0"/>',
        *floor_geoms,
    ]
    for obj in welded:
        lines += _body(obj, indent="      ", free=False)
    lines.append("    </body>")
    for obj in free:
        lines += _body(obj, indent="    ", free=True)
    lines += ["  </worldbody>", "</mujoco>"]
    return "\n".join(lines) + "\n"


def _body(obj: PreparedObject, *, indent: str, free: bool) -> List[str]:
    i = indent
    out = [f'{i}<body name="{obj.object_id}" pos="{_v(obj.position)}" quat="{_v(obj.quat_wxyz)}">']
    if free:
        out.append(f"{i}  <freejoint/>")
    inertial = obj.inertial
    out.append(
        f'{i}  <inertial pos="{_v(inertial.com)}" mass="{_f(inertial.mass)}" '
        f'fullinertia="{_v(inertial.inertia)}"/>'
    )
    friction = f'friction="{_f(inertial.friction)} 0.005 0.0001"'
    if obj.collision.method == "coacd":
        for k in range(len(obj.collision.hulls)):
            out.append(f'{i}  <geom type="mesh" mesh="{obj.object_id}_hull{k}" {friction}/>')
    else:
        w, h, d = obj.dimensions
        out.append(
            f'{i}  <geom type="box" size="{_v((w / 2, h / 2, d / 2))}" '
            f'pos="{_v((0, h / 2, 0))}" {friction}/>'
        )
    out.append(f"{i}</body>")
    return out


def _walls(width: float, length: float, height: float, openings: Sequence[Mapping[str, Any]]):
    """Wall boxes on the floor body, split around floor-level openings (doors)."""
    t = WALL_THICKNESS_M
    walls = {
        # name: (axis along the wall, fixed coordinate, wall span half-length)
        "wall_px": ("z", width / 2 + t / 2, length / 2 + t),
        "wall_nx": ("z", -width / 2 - t / 2, length / 2 + t),
        "wall_pz": ("x", length / 2 + t / 2, width / 2 + t),
        "wall_nz": ("x", -length / 2 - t / 2, width / 2 + t),
    }
    gaps = {name: [] for name in walls}
    for opening in sorted(openings, key=lambda o: str(o.get("id"))):
        pos = opening.get("position") or [0, 0, 0]
        if float(pos[1]) > FLOOR_LEVEL_TOLERANCE_M:
            continue  # windows: wall stays solid
        half_w = float(opening.get("widthM", 0)) / 2
        top = min(float(opening.get("heightM", height)), height)
        x, z = float(pos[0]), float(pos[2])
        distances = {
            "wall_px": abs(x - width / 2),
            "wall_nx": abs(x + width / 2),
            "wall_pz": abs(z - length / 2),
            "wall_nz": abs(z + length / 2),
        }
        name = min(distances, key=lambda k: (distances[k], k))
        centre = z if walls[name][0] == "z" else x
        gaps[name].append((centre - half_w, centre + half_w, top, str(opening.get("id"))))

    geoms = []
    for name, (along, fixed, half_span) in walls.items():
        cuts = sorted(gaps[name])
        start = -half_span
        pieces = []
        for lo, hi, top, oid in cuts:
            if lo > start:
                pieces.append((start, lo, 0.0, height, f"{name}_{len(pieces)}"))
            if top < height:
                pieces.append((lo, hi, top, height, f"{name}_lintel_{oid}"))
            start = max(start, hi)
        if start < half_span:
            pieces.append((start, half_span, 0.0, height, f"{name}_{len(pieces)}"))
        for lo, hi, y0, y1, gname in pieces:
            mid, half = (lo + hi) / 2, (hi - lo) / 2
            if along == "z":
                pos, size = (fixed, (y0 + y1) / 2, mid), (t / 2, (y1 - y0) / 2, half)
            else:
                pos, size = (mid, (y0 + y1) / 2, fixed), (half, (y1 - y0) / 2, t / 2)
            geoms.append(
                f'      <geom name="{gname}" type="box" size="{_v(size)}" pos="{_v(pos)}"/>'
            )
    return geoms
