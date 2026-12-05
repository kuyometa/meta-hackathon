"""SafeTwin AI simulation library: seeded engines, Safety Modules and model pipelines.

Pure Python, no HTTP layer, no keys. The backend imports the public interface below.
"""

from safetwin_sim.api import (
    InvalidRunRequestError,
    PhysicsMujocoInputError,
    UnknownModuleError,
    UnsupportedEngineError,
    get_poses,
    list_module_ids,
    load_module,
    run_module,
)
from safetwin_sim.engines.physics_shake import (
    ENGINE_VERSION as PHYSICS_SHAKE_VERSION,
)
from safetwin_sim.engines.physics_shake import (
    GroundMotion,
    PhysicsShakeInputError,
    ground_motion_from_scenario,
    run_physics_shake,
)

__version__ = "0.1.0"

__all__ = [
    "PHYSICS_SHAKE_VERSION",
    "InvalidRunRequestError",
    "PhysicsMujocoInputError",
    "UnknownModuleError",
    "UnsupportedEngineError",
    "get_poses",
    "list_module_ids",
    "load_module",
    "run_module",
    "GroundMotion",
    "PhysicsShakeInputError",
    "ground_motion_from_scenario",
    "run_physics_shake",
]
