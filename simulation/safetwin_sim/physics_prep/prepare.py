"""Per-object physics prep and the room-level entry point (issue #54)."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, Iterable, List, Mapping, Optional, Tuple

from safetwin_sim.physics_prep.collision import (
    BUDGET_S,
    MAX_HULLS,
    Collision,
    box_collision,
    coacd_collision,
)
from safetwin_sim.physics_prep.inertia import Inertial, body_inertial
from safetwin_sim.physics_prep.mesh import (
    MeshError,
    MeshSource,
    load_mesh,
    mesh_hash,
    metric_scale,
    to_object_frame,
)
from safetwin_sim.playback import quat_from_euler_xyz

Vec3 = Tuple[float, float, float]


@dataclass(frozen=True)
class PreparedObject:
    object_id: str
    dimensions: Vec3  # width, height, depth (m)
    position: Vec3  # base-footprint centre, room frame (m)
    quat_wxyz: Tuple[float, float, float, float]  # MuJoCo order
    anchored: bool
    inertial: Inertial
    collision: Collision
    metric_scale: Optional[Vec3]  # per-axis factor applied to the GLB, None without mesh
    mesh_hash: Optional[str]
    warnings: Tuple[str, ...] = ()

    def contract_fields(self) -> Dict[str, Any]:
        """Values for ``Object.collision`` and ``physics.inertiaFrom`` (contract v1.2)."""
        return {
            "collision": {"method": self.collision.method, "hulls": self.collision.hull_count},
            "inertiaFrom": self.inertial.method,
            "metricScale": list(self.metric_scale) if self.metric_scale else None,
        }


def prepare_object(
    obj: Mapping[str, Any],
    mesh_source: Optional[MeshSource] = None,
    *,
    anchored: bool = False,
    cache_dir: Optional[Path] = None,
    max_hulls: int = MAX_HULLS,
    budget_s: float = BUDGET_S,
) -> PreparedObject:
    """Scale the mesh to ``dimensionsM``, decompose it and compute mass properties.

    ``mesh_source`` is the object's normalized GLB (bytes or path); ``None`` (or an
    object with ``asset.kind == "primitive"``) uses the box fallback.
    """
    oid = str(obj["id"])
    dims = obj["dimensionsM"]
    warnings: List[str] = []
    mesh = scale = digest = None
    # Contract v1.2 calls it "primitive"; "primitive_fallback" is the older spelling.
    primitive = (obj.get("asset") or {}).get("kind") in ("primitive", "primitive_fallback")
    if mesh_source is not None and not primitive:
        try:
            raw = load_mesh(mesh_source)
            scale = metric_scale(raw, dims)
            mesh = to_object_frame(raw, dims)
            digest = mesh_hash(mesh)
        except MeshError as exc:
            warnings.append(f"{oid}: {exc}; using a box")
            mesh = scale = None

    collision = (
        coacd_collision(mesh, max_hulls=max_hulls, budget_s=budget_s, cache_dir=cache_dir)
        if mesh is not None
        else box_collision("primitive fallback" if primitive else "no mesh")
    )
    if collision.method == "box" and mesh is not None:
        warnings.append(f"{oid}: {collision.reason}; using a box")

    transform = obj.get("transform") or {}
    position = tuple(float(v) for v in transform.get("position", (0, 0, 0)))
    x, y, z, w = quat_from_euler_xyz(transform.get("rotation", (0, 0, 0)))
    anchored = (
        anchored
        or (obj.get("physics") or {}).get("anchored") == "yes"
        or (obj.get("attributes") or {}).get("mount") == "wall"  # wall-mounted (#78): welded
    )
    return PreparedObject(
        object_id=oid,
        dimensions=(float(dims["width"]), float(dims["height"]), float(dims["depth"])),
        position=position,  # type: ignore[arg-type]
        quat_wxyz=(w, x, y, z),
        anchored=anchored,
        inertial=body_inertial(obj, mesh),
        collision=collision,
        metric_scale=scale,
        mesh_hash=digest,
        warnings=tuple(warnings),
    )


def prepare_room(
    room_session: Mapping[str, Any],
    meshes: Optional[Mapping[str, MeshSource]] = None,
    *,
    anchored_ids: Iterable[str] = (),
    cache_dir: Optional[Path] = None,
    max_hulls: int = MAX_HULLS,
    budget_s: float = BUDGET_S,
) -> Dict[str, Any]:
    """Prepare every object and build the room MJCF.

    Returns ``{"mjcf": str, "objects": [PreparedObject], "warnings": [str]}``. The same
    twin, meshes and parameters give the same MJCF text.
    """
    from safetwin_sim.physics_prep.room_mjcf import build_room_mjcf

    meshes = meshes or {}
    anchored = set(anchored_ids)
    prepared = [
        prepare_object(
            obj,
            meshes.get(str(obj["id"])),
            anchored=str(obj["id"]) in anchored,
            cache_dir=cache_dir,
            max_hulls=max_hulls,
            budget_s=budget_s,
        )
        for obj in sorted(room_session.get("objects", []), key=lambda o: str(o["id"]))
    ]
    return {
        "mjcf": build_room_mjcf(room_session, prepared),
        "objects": prepared,
        "warnings": [w for p in prepared for w in p.warnings],
    }
