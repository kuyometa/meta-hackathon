"""physics_mujoco engine (ADR-0004). #52: shake-table skeleton and box test.

Importing this package needs ``mujoco`` and ``numpy``. ``physics_shake`` stays
stdlib-only and is the labelled fallback.
"""

from safetwin_sim.engines.physics_mujoco.shake_table import (
    Box,
    FloorMotion,
    Trajectory,
    build_mjcf,
    simulate,
    tip_onset,
)

__all__ = ["Box", "FloorMotion", "Trajectory", "build_mjcf", "simulate", "tip_onset"]
