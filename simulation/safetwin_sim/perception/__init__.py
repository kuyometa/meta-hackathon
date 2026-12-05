"""Perception pipelines: fal SAM 3 / SAM 3D output → twin objects (ADR-0003, #32).

Pure functions over the JSON and GLB bytes that the backend passes in. No network, no keys.
"""

from safetwin_sim.perception.fal_sam3 import box_cxcywh_to_bbox2d, detections_from_fal
from safetwin_sim.perception.fal_sam3d import (
    WALL_LABELS,
    build_twin_objects,
    machine_label,
    snap_yaw_to_wall,
    yaw_from_rotation,
)
from safetwin_sim.perception.glb import (
    GlbError,
    glb_stats,
    local_bounds,
    normalize_glb,
    read_glb,
    write_glb,
)
from safetwin_sim.perception.merge_views import MergeError, merge_views
from safetwin_sim.perception.metric_scale import (
    ANCHOR_LABELS,
    apply_metric_scale,
    make_metric_twin,
)
from safetwin_sim.perception.openings import openings_from_detections

__all__ = [
    "ANCHOR_LABELS",
    "WALL_LABELS",
    "apply_metric_scale",
    "make_metric_twin",
    "MergeError",
    "merge_views",
    "openings_from_detections",
    "snap_yaw_to_wall",
    "yaw_from_rotation",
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
