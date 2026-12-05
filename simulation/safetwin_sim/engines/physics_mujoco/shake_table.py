"""MuJoCo shake table: a driven floor and free rigid boxes (issue #52, ADR-0004).

This is the skeleton of the ``physics_mujoco`` engine. It builds the MJCF in code,
drives a floor body along x/z with a synthetic training shake, and records the boxes'
poses. Room events, the verifier and the earthquake module come in #54 and #55.

Frame and units: the room frame from contracts/README.md (meters, seconds, radians,
**y up**). MuJoCo runs with ``gravity = (0, -g, 0)``, so poses need no axis conversion.

Floor drive: the floor is a body with two slide joints (x and z). Before every step
its position and velocity are set to the analytic signal

    d(t) = axis · e(t) · A · sin(ωt + φ),   e(t) = min(1, t / rampSec),

which is the same seeded signal as ``physics_shake`` and scene.v1 ``groundShake``.
The velocity includes the ramp term (``e'·A·sin``), so the floor's acceleration is
exactly ``d''(t)``. The floor is kinematic: contact forces from the boxes do not move it.

MuJoCo references (mujoco.readthedocs.io, 3.3.x): MJCF ``option/@gravity``,
``option/@timestep``, ``joint/@type="slide"``, ``freejoint``, ``geom/@friction``;
Python bindings ``MjModel.from_xml_string``, ``MjData``, ``mj_step``, ``mj_forward``.
"""

from __future__ import annotations

import math
import random
import time
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Sequence, Tuple

import mujoco
import numpy as np

G = 9.81
TIMESTEP_S = 0.001
"""Integrator step (s)."""

CONTACT_SOLREF = (0.002, 1.0)
"""Contact ``solref`` (time constant s, damping ratio). MuJoCo's default (0.02, 1) is soft:
in the box test the heel unloads elastically and boxes start to rock at 0.6–0.85 of
``tan(α)·g``. 0.002 s is the stiffest value the MuJoCo docs recommend for this timestep
(time constant ≥ 2 × timestep), and it brings uplift to the rigid-block threshold.
Source: mujoco.readthedocs.io/en/3.3.7/modeling.html, Solver parameters → Reference: "The
timeconst parameter should be at least two times larger than the simulation time step"."""

DEFAULT_FRICTION = 1.0
"""Sliding friction for the box-floor contact in the box test. It is chosen above
tan(α) for every tested box, so the boxes rock instead of slide. The room engine (#55)
uses the module's assumed μ instead."""

FLOOR_MASS_KG = 1.0e6
"""The floor dofs need a mass, but the floor is kinematic: its position and velocity are
overwritten every step. With a light floor (1000 kg), contact impulses from one rocking
box move the floor within a step and disturb the other boxes. In the box test a dresser
started to tilt at 0.5·tan(α)·g because of that. 1e6 kg removes the coupling."""

FLOOR_HALF_EXTENT_M = 10.0
FLOOR_THICKNESS_M = 0.1

UPLIFT_TILT_RAD = 1.0e-4
"""Tilt that counts as uplift (rocking started). It is 10x the contact-compliance tilt
of a box at rest under ``CONTACT_SOLREF`` (≤1e-5 rad in the box test)."""


@dataclass(frozen=True)
class Box:
    """A rigid, uniform box resting on the floor (room frame, meters, kg)."""

    name: str
    width: float  # local x
    height: float  # local y
    depth: float  # local z
    position: Tuple[float, float] = (0.0, 0.0)  # base-footprint centre (x, z)
    yaw: float = 0.0
    mass_kg: float = 50.0
    friction: float = DEFAULT_FRICTION

    @property
    def tip_angle_rad(self) -> float:
        """α = atan(half depth / COM height), for tipping toward ±z (local)."""
        return math.atan((self.depth / 2) / (self.height / 2))

    @property
    def static_tip_acceleration(self) -> float:
        """Quasi-static tip threshold ``tan(α)·g`` in m/s²."""
        return math.tan(self.tip_angle_rad) * G


@dataclass(frozen=True)
class FloorMotion:
    """Synthetic training shake ``d(t) = axis · e(t)·A·sin(2πft + φ)``."""

    amplitude_m: float
    frequency_hz: float
    seed: int
    ramp_s: float
    axis: Tuple[float, float] = (0.0, 1.0)  # (x, z) horizontal unit vector
    phase_rad: float = field(init=False)

    def __post_init__(self) -> None:
        # Same phase draw as physics_shake: random.Random(seed).uniform(0, 2π).
        object.__setattr__(self, "phase_rad", random.Random(self.seed).uniform(0.0, 2 * math.pi))

    @property
    def omega(self) -> float:
        return 2 * math.pi * self.frequency_hz

    def _envelope(self, t: float) -> Tuple[float, float]:
        if self.ramp_s <= 0 or t >= self.ramp_s:
            return 1.0, 0.0
        return t / self.ramp_s, 1.0 / self.ramp_s

    def displacement(self, t: float) -> float:
        e, _ = self._envelope(t)
        return e * self.amplitude_m * math.sin(self.omega * t + self.phase_rad)

    def velocity(self, t: float) -> float:
        e, de = self._envelope(t)
        s, c = math.sin(self.omega * t + self.phase_rad), math.cos(self.omega * t + self.phase_rad)
        return self.amplitude_m * (de * s + e * self.omega * c)

    def acceleration(self, t: float) -> float:
        e, de = self._envelope(t)
        s, c = math.sin(self.omega * t + self.phase_rad), math.cos(self.omega * t + self.phase_rad)
        return self.amplitude_m * (2 * de * self.omega * c - e * self.omega**2 * s)


def build_mjcf(
    boxes: Sequence[Box],
    *,
    timestep: float = TIMESTEP_S,
    solref: Tuple[float, float] = CONTACT_SOLREF,
) -> str:
    """MJCF for a driven floor plus free boxes, in the room frame (y up)."""
    parts = [
        '<mujoco model="safetwin_shake_table">',
        f'  <option timestep="{timestep}" gravity="0 {-G} 0"/>',
        "  <worldbody>",
        '    <body name="floor" pos="0 0 0">',
        '      <joint name="floor_x" type="slide" axis="1 0 0" damping="0"/>',
        '      <joint name="floor_z" type="slide" axis="0 0 1" damping="0"/>',
        f'      <geom name="floor_geom" type="box" '
        f'size="{FLOOR_HALF_EXTENT_M} {FLOOR_THICKNESS_M / 2} {FLOOR_HALF_EXTENT_M}" '
        f'pos="0 {-FLOOR_THICKNESS_M / 2} 0" mass="{FLOOR_MASS_KG}" '
        f'solref="{solref[0]} {solref[1]}" '
        f'friction="{DEFAULT_FRICTION} 0.005 0.0001"/>',
        "    </body>",
    ]
    for box in boxes:
        qw, qy = math.cos(box.yaw / 2), math.sin(box.yaw / 2)  # yaw about +y
        parts += [
            f'    <body name="{box.name}" pos="{box.position[0]} {box.height / 2} '
            f'{box.position[1]}" quat="{qw} 0 {qy} 0">',
            "      <freejoint/>",
            f'      <geom type="box" size="{box.width / 2} {box.height / 2} {box.depth / 2}" '
            f'solref="{solref[0]} {solref[1]}" '
            f'mass="{box.mass_kg}" friction="{box.friction} 0.005 0.0001"/>',
            "    </body>",
        ]
    parts += ["  </worldbody>", "</mujoco>"]
    return "\n".join(parts)


@dataclass
class Trajectory:
    """Recorded run. ``positions[i, k]`` is the COM of box k at ``times[i]`` (room frame,
    relative to the shaking floor); ``quaternions[i, k]`` is ``[w, x, y, z]`` (MuJoCo)."""

    times: np.ndarray
    floor_displacement: np.ndarray
    floor_acceleration: np.ndarray
    positions: np.ndarray
    quaternions: np.ndarray
    wall_time_s: float
    box_names: List[str]

    def tilt_rad(self, k: int) -> np.ndarray:
        """Angle between box k's local up axis and room up, per sample."""
        w, x, y, z = (self.quaternions[:, k, i] for i in range(4))
        up_y = 1 - 2 * (x * x + z * z)  # R[1,1] of the box rotation
        return np.arccos(np.clip(up_y, -1.0, 1.0))


def simulate(
    boxes: Sequence[Box],
    motion: FloorMotion,
    duration_s: float,
    *,
    record_hz: float = 200.0,
    timestep: float = TIMESTEP_S,
    solref: Tuple[float, float] = CONTACT_SOLREF,
) -> Trajectory:
    """Run the shake table and record box poses at ``record_hz``. Deterministic."""
    model = mujoco.MjModel.from_xml_string(build_mjcf(boxes, timestep=timestep, solref=solref))
    data = mujoco.MjData(model)
    jx = model.joint("floor_x")
    jz = model.joint("floor_z")
    qx, qz = int(jx.qposadr[0]), int(jz.qposadr[0])
    vx, vz = int(jx.dofadr[0]), int(jz.dofadr[0])
    body_ids = [model.body(b.name).id for b in boxes]
    ax, az = motion.axis

    steps = int(round(duration_s / timestep))
    every = max(1, int(round(1.0 / (record_hz * timestep))))
    times: List[float] = []
    floor_d: List[float] = []
    floor_a: List[float] = []
    pos: List[np.ndarray] = []
    quat: List[np.ndarray] = []

    def drive(t: float) -> None:
        d, v = motion.displacement(t), motion.velocity(t)
        data.qpos[qx], data.qpos[qz] = ax * d, az * d
        data.qvel[vx], data.qvel[vz] = ax * v, az * v

    start = time.perf_counter()
    drive(0.0)
    mujoco.mj_forward(model, data)
    for i in range(steps + 1):
        t = i * timestep
        if i % every == 0:
            d = motion.displacement(t)
            floor = np.array([ax * d, 0.0, az * d])
            times.append(round(t, 6))
            floor_d.append(d)
            floor_a.append(motion.acceleration(t))
            pos.append(np.array([data.xpos[b] - floor for b in body_ids]))
            quat.append(np.array([data.xquat[b] for b in body_ids]))
        if i == steps:
            break
        drive(t)
        mujoco.mj_step(model, data)
    wall = time.perf_counter() - start

    return Trajectory(
        times=np.array(times),
        floor_displacement=np.array(floor_d),
        floor_acceleration=np.array(floor_a),
        positions=np.array(pos),
        quaternions=np.array(quat),
        wall_time_s=wall,
        box_names=[b.name for b in boxes],
    )


def tip_onset(
    trajectory: Trajectory, k: int, *, uplift_tilt_rad: float = UPLIFT_TILT_RAD
) -> Optional[Dict[str, float]]:
    """Rocking onset of box k, or ``None`` if it never lifts.

    ``timeSec`` is the first sample with tilt above ``uplift_tilt_rad``. ``acceleration``
    is the largest ``|floor acceleration|`` up to then (m/s²): with a ramped shake the
    peaks only grow, so this is the peak that started the rocking. Comparing it with
    ``Box.static_tip_acceleration`` is the box test (issue #52).
    """
    tilt = trajectory.tilt_rad(k)
    above = np.nonzero(tilt > uplift_tilt_rad)[0]
    if len(above) == 0:
        return None
    i = int(above[0])
    return {
        "timeSec": float(trajectory.times[i]),
        "acceleration": float(np.abs(trajectory.floor_acceleration[: i + 1]).max()),
    }
