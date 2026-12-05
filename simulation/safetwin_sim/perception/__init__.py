"""Perception pipelines: fal SAM 3 / SAM 3D output → twin objects (ADR-0003, #32).

Pure functions over the JSON and GLB bytes that the backend passes in. No network, no keys.
"""

from safetwin_sim.perception.fal_sam3 import box_cxcywh_to_bbox2d, detections_from_fal
from safetwin_sim.perception.fal_sam3d import WALL_LABELS, build_twin_objects, machine_label
from safetwin_sim.perception.glb import (
    GlbError,
    glb_stats,
    local_bounds,
    normalize_glb,
    read_glb,
    write_glb,
)

__all__ = [
    "WALL_LABELS",
    "GlbError",
    "box_cxcywh_to_bbox2d",
    "build_twin_objects",
    "detections_from_fal",
    "glb_stats",
    "local_bounds",
    "machine_label",
    "normalize_glb",
    "read_glb",
    "write_glb",
]
