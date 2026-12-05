"""Physics prep (issue #54, spec §10, ADR-0004): twin + GLBs → one MuJoCo room scene.

Needs ``mujoco``, ``trimesh``, ``coacd`` and ``numpy`` (pinned in #52). See the module
docstrings for the assumptions: :mod:`.mesh` (metric scale), :mod:`.collision` (CoACD,
budget, cache, box fallback), :mod:`.inertia` (mass, COM, inertia, friction) and
:mod:`.room_mjcf` (floor, walls, door, bodies).
"""

from safetwin_sim.physics_prep.collision import Collision, box_collision, coacd_collision
from safetwin_sim.physics_prep.inertia import Inertial, PhysicsPrepError, body_inertial
from safetwin_sim.physics_prep.mesh import MeshError, load_mesh, metric_scale, to_object_frame
from safetwin_sim.physics_prep.prepare import PreparedObject, prepare_object, prepare_room
from safetwin_sim.physics_prep.room_mjcf import build_room_mjcf

__all__ = [
    "Collision",
    "Inertial",
    "MeshError",
    "PhysicsPrepError",
    "PreparedObject",
    "body_inertial",
    "box_collision",
    "build_room_mjcf",
    "coacd_collision",
    "load_mesh",
    "metric_scale",
    "prepare_object",
    "prepare_room",
    "to_object_frame",
]
