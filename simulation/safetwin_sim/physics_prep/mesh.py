"""Object meshes in the object frame, scaled to the user-confirmed size (issue #54).

Input is the *normalized* GLB from perception (#32): its root node puts the SAM 3D mesh
in the object frame (origin = base-footprint centre, local +x width, +y height, +z depth
= front; contracts/README.md Conventions). SAM 3D gives no metric guarantee, and the user
may correct the size on the confirm screen, so each axis is scaled so that the mesh
bounding box equals the confirmed ``dimensionsM`` (``metricScale``), then the mesh is
re-centred: x/z centred on the origin, bottom at y = 0.

Only trimesh features that need no scipy are used (loading, bounds, volume, inertia).
"""

from __future__ import annotations

import hashlib
import io
from typing import Mapping, Tuple, Union

import numpy as np
import trimesh

Vec3 = Tuple[float, float, float]
MeshSource = Union[bytes, str, "trimesh.Trimesh"]


class MeshError(ValueError):
    """The mesh cannot be used (empty, degenerate or unreadable)."""


def load_mesh(source: MeshSource) -> trimesh.Trimesh:
    """One triangle mesh from GLB bytes, a file path or a Trimesh (node transforms applied)."""
    if isinstance(source, trimesh.Trimesh):
        return source.copy()
    try:
        if isinstance(source, (bytes, bytearray)):
            loaded = trimesh.load(io.BytesIO(bytes(source)), file_type="glb", force="scene")
        else:
            loaded = trimesh.load(source, force="scene")
    except Exception as exc:  # trimesh raises many types for bad files
        raise MeshError(f"cannot read mesh: {exc}") from exc
    meshes = [g for g in loaded.dump() if isinstance(g, trimesh.Trimesh) and len(g.faces)]
    if not meshes:
        raise MeshError("mesh has no triangles")
    return trimesh.util.concatenate(meshes) if len(meshes) > 1 else meshes[0]


def extents(mesh: trimesh.Trimesh) -> Vec3:
    lo, hi = mesh.bounds
    return tuple(float(v) for v in (hi - lo))  # type: ignore[return-value]


def metric_scale(mesh: trimesh.Trimesh, dimensions: Mapping[str, float]) -> Vec3:
    """Per-axis factors that bring the mesh bounding box to (width, height, depth)."""
    target = (float(dimensions["width"]), float(dimensions["height"]), float(dimensions["depth"]))
    size = extents(mesh)
    if min(size) <= 1e-9:
        raise MeshError(f"mesh is flat along an axis (extents {size})")
    return tuple(t / s for t, s in zip(target, size))  # type: ignore[return-value]


def to_object_frame(mesh: trimesh.Trimesh, dimensions: Mapping[str, float]) -> trimesh.Trimesh:
    """Scaled copy with bbox = ``dimensionsM``, x/z centred and the bottom at y = 0."""
    scale = np.array(metric_scale(mesh, dimensions))
    out = mesh.copy()
    vertices = np.asarray(out.vertices, dtype=float) * scale
    lo, hi = vertices.min(axis=0), vertices.max(axis=0)
    shift = np.array([-(lo[0] + hi[0]) / 2, -lo[1], -(lo[2] + hi[2]) / 2])
    out.vertices = vertices + shift
    return out


def mesh_hash(mesh: trimesh.Trimesh) -> str:
    """SHA-256 of the vertices (rounded to 1 µm) and faces: a cache key stable across loads."""
    h = hashlib.sha256()
    h.update(np.round(np.asarray(mesh.vertices, dtype=float), 6).astype("<f8").tobytes())
    h.update(np.asarray(mesh.faces, dtype="<i8").tobytes())
    return h.hexdigest()
