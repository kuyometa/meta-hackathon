"""Issue #52: MuJoCo box test for the physics_mujoco skeleton.

A free box on a ramped sine shake table starts to rock when the floor acceleration
reaches the quasi-static threshold ``tan(α)·g``, with ``α = atan(half depth / COM
height)`` (rigid-block rocking criterion, Housner 1963, "The behavior of inverted
pendulum structures during earthquakes", BSSA 53(2)). The acceptance band is ±15%.
"""

import math
import time

import numpy as np
import pytest

from safetwin_sim.engines.physics_mujoco import Box, FloorMotion, simulate, tip_onset

# Three aspect ratios (h/d = 6.3, 2.4, 2.0): a tall bookcase, a dresser and a low cabinet.
# They stand 3 m apart on the same floor, so one run tests all three.
BOXES = [
    Box("bookcase", width=0.8, height=1.9, depth=0.3, position=(0.0, 0.0)),
    Box("dresser", width=1.0, height=1.2, depth=0.5, position=(3.0, 0.0)),
    Box("cabinet", width=0.6, height=0.8, depth=0.4, position=(-3.0, 0.0)),
]
RAMP_S = 60.0


def ramped_motion(frequency_hz, final_peak_ms2, seed=42):
    """Shake along z (the boxes' depth axis), ramping linearly to ``final_peak_ms2``."""
    amplitude = final_peak_ms2 / (2 * math.pi * frequency_hz) ** 2
    return FloorMotion(amplitude, frequency_hz, seed, RAMP_S, axis=(0.0, 1.0))


@pytest.fixture(scope="module", params=[1.0, 2.0], ids=["1Hz", "2Hz"])
def ramp_run(request):
    motion = ramped_motion(request.param, final_peak_ms2=1.6 * BOXES[2].static_tip_acceleration)
    return simulate(BOXES, motion, RAMP_S)


@pytest.mark.parametrize("k", range(len(BOXES)), ids=[b.name for b in BOXES])
def test_tip_onset_within_15_percent_of_static_threshold(ramp_run, k):
    box = BOXES[k]
    onset = tip_onset(ramp_run, k)
    assert onset is not None, f"{box.name} never lifted"
    ratio = onset["acceleration"] / box.static_tip_acceleration
    assert 0.85 <= ratio <= 1.15, f"{box.name}: onset {ratio:.3f} x tan(alpha)*g"


def test_no_uplift_below_threshold():
    box = BOXES[1]
    motion = ramped_motion(1.0, final_peak_ms2=0.8 * box.static_tip_acceleration)
    trajectory = simulate([box], motion, 20.0)
    assert tip_onset(trajectory, 0) is None
    assert trajectory.tilt_rad(0).max() < 1e-4


def test_strong_shake_tips_the_tall_box_over():
    box = BOXES[0]
    motion = FloorMotion(0.4, 1.0, 7, 2.0)  # peak 15.8 m/s², 10x its threshold
    trajectory = simulate([box], motion, 5.0)
    assert trajectory.tilt_rad(0)[-1] > math.radians(60)


def test_same_seed_gives_identical_trajectory():
    motion = FloorMotion(0.2, 1.5, 42, 3.0)
    first, second = simulate(BOXES, motion, 4.0), simulate(BOXES, motion, 4.0)
    assert np.array_equal(first.positions, second.positions)
    assert np.array_equal(first.quaternions, second.quaternions)
    other = simulate(BOXES, FloorMotion(0.2, 1.5, 43, 3.0), 4.0)
    assert not np.array_equal(first.quaternions, other.quaternions)


def test_floor_drive_matches_analytic_signal():
    motion = FloorMotion(0.1, 2.0, 5, 1.0, axis=(1.0, 0.0))
    t = 0.37
    h = 1e-5
    numeric_v = (motion.displacement(t + h) - motion.displacement(t - h)) / (2 * h)
    numeric_a = (motion.velocity(t + h) - motion.velocity(t - h)) / (2 * h)
    assert motion.velocity(t) == pytest.approx(numeric_v, rel=1e-6)
    assert motion.acceleration(t) == pytest.approx(numeric_a, rel=1e-6)
    assert FloorMotion(0.1, 2.0, 5, 1.0).phase_rad == FloorMotion(0.1, 2.0, 5, 1.0).phase_rad


def test_box_rests_in_room_frame_y_up():
    trajectory = simulate(BOXES, FloorMotion(0.0, 1.0, 1, 0.0), 1.0)
    for k, box in enumerate(BOXES):
        assert trajectory.positions[-1, k, 1] == pytest.approx(box.height / 2, abs=1e-3)
        assert trajectory.tilt_rad(k)[-1] < 1e-4


def test_ten_seconds_of_three_boxes_runs_well_under_5_s():
    start = time.perf_counter()
    trajectory = simulate(BOXES, FloorMotion(0.3, 1.5, 42, 6.0), 10.0)
    elapsed = time.perf_counter() - start
    print(f"\n10 s simulated (3 boxes, 1 ms step): wall {elapsed:.2f} s")
    assert len(trajectory.times) == 2001
    assert elapsed < 5.0
