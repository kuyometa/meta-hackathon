"""Mass, centre of mass, inertia and friction of one object (issue #54, spec §10).

* **Mass:** ``physics.massKg`` (the user-confirmed or Glimmer-estimated value). A missing
  mass is an error: unknowns stay unknown (contracts/README.md), so this module does not
  guess one. The backend's estimator (#61) fills it, with a category fallback.
* **Inertia:** from the mesh volume when the scaled mesh is watertight (uniform density
  ``massKg / volume``; trimesh ``moment_inertia`` about the centre of mass). Otherwise, or
  when ``physics.inertiaFrom == "box"``, a uniform solid box:
  ``Ixx = m(h²+d²)/12, Iyy = m(w²+d²)/12, Izz = m(w²+h²)/12``.
* **Centre of mass:** the mesh or box centroid. When ``physics.comHeightM`` is set
  (top-heavy contents, e.g. a full bookshelf) the COM height is raised to it, x/z stay
  centred. The inertia tensor is kept about the new COM (approximation: the contents'
  own distribution is unknown).
* **Friction:** ``physics.friction`` if given, else 0.4, the same dry wood-on-wood value
  ``physics_shake`` uses (Engineering ToolBox, "Friction and Friction Coefficients for
  some Common Materials": wood–wood, clean 0.25–0.5).

Units: kg, m, kg·m². Object frame: origin at the base-footprint centre, y up.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Mapping, Optional, Tuple

import numpy as np
import trimesh

from safetwin_sim.engines.physics_shake import FRICTION_COEFFICIENT

DEFAULT_FRICTION = FRICTION_COEFFICIENT

Vec3 = Tuple[float, float, float]
Inertia6 = Tuple[float, float, float, float, float, float]  # ixx iyy izz ixy ixz iyz


class PhysicsPrepError(ValueError):
    """The twin lacks a value physics prep needs (e.g. ``massKg``)."""


@dataclass(frozen=True)
class Inertial:
    mass: float
    com: Vec3
    inertia: Inertia6  # MuJoCo fullinertia order, about ``com``
    method: str  # "mesh_volume" | "box"
    friction: float


def body_inertial(obj: Mapping[str, Any], mesh: Optional[trimesh.Trimesh]) -> Inertial:
    oid = obj.get("id")
    physics = obj.get("physics") or {}
    mass = physics.get("massKg")
    if isinstance(mass, bool) or not isinstance(mass, (int, float)) or mass <= 0:
        raise PhysicsPrepError(f"{oid}: physics.massKg is required (got {mass!r})")
    mass = float(mass)
    dims = obj["dimensionsM"]
    w, h, d = float(dims["width"]), float(dims["height"]), float(dims["depth"])

    use_mesh = (
        mesh is not None
        and physics.get("inertiaFrom") != "box"
        and mesh.is_watertight
        and mesh.volume > 1e-9
    )
    if use_mesh:
        tensor = np.asarray(mesh.moment_inertia, dtype=float) * (mass / float(mesh.volume))
        com = [float(c) for c in mesh.center_mass]
        inertia = (
            tensor[0, 0],
            tensor[1, 1],
            tensor[2, 2],
            tensor[0, 1],
            tensor[0, 2],
            tensor[1, 2],
        )
        method = "mesh_volume"
    else:
        com = [0.0, h / 2, 0.0]
        inertia = (
            mass * (h * h + d * d) / 12,
            mass * (w * w + d * d) / 12,
            mass * (w * w + h * h) / 12,
            0.0,
            0.0,
            0.0,
        )
        method = "box"

    com_height = physics.get("comHeightM")
    if isinstance(com_height, (int, float)) and not isinstance(com_height, bool):
        if not 0 < com_height < h:
            raise PhysicsPrepError(f"{oid}: comHeightM {com_height} is outside (0, {h})")
        com[1] = float(com_height)

    friction = physics.get("friction")
    if isinstance(friction, bool) or not isinstance(friction, (int, float)) or friction < 0:
        friction = DEFAULT_FRICTION
    return Inertial(
        mass=mass,
        com=(com[0], com[1], com[2]),
        inertia=tuple(float(v) for v in inertia),  # type: ignore[arg-type]
        method=method,
        friction=float(friction),
    )
