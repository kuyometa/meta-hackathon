"""Issue #53: independent verifier (Housner rocking block + ±20% mass sensitivity)."""

import json
import math
from pathlib import Path

import pytest

from safetwin_sim import run_module
from safetwin_sim.verifier import (
    FloorAcceleration,
    floor_acceleration_from_physics_shake,
    outcomes_from_events,
    restitution,
    simulate_rocking,
    tip_angle,
    verify,
)
from safetwin_sim.verifier.rocking import sample

CONTRACTS = Path(__file__).resolve().parents[2] / "contracts"
G = 9.81

# Bookcase 0.8 x 1.9 x 0.3 m: b = 0.15 m (half depth), h = 0.95 m (COM, uniform).
B, H = 0.15, 0.95
ALPHA = math.atan(B / H)  # 0.15660 rad = 8.97 deg
THRESHOLD = G * B / H  # g·tan(α) = 1.549 m/s²


def ramped_sine(peak, frequency_hz, ramp_s=1.0):
    w = 2 * math.pi * frequency_hz
    return lambda t: peak * min(1.0, t / ramp_s) * math.sin(w * t)


def bookcase(oid="obj_01", yaw=0.0, base_y=0.0, anchored="unknown", height=1.9):
    return {
        "id": oid,
        "label": "bookshelf",
        "dimensionsM": {"width": 0.8, "height": height, "depth": 0.3},
        "transform": {"position": [0.0, base_y, 0.0], "rotation": [0, yaw, 0], "scale": [1, 1, 1]},
        "physics": {"massKg": None, "anchored": anchored, "mobility": "static"},
    }


# --- Rocking model, hand-computed ------------------------------------------------------


def test_tip_angle_and_restitution_hand_values():
    # α = atan(0.15 / 0.95) = 0.156602 rad; sin²α = b²/(b²+h²) = 0.0225/0.925 = 0.024324;
    # r = 1 - 1.5·0.024324 = 0.963514
    assert tip_angle(B, H) == pytest.approx(0.156602, abs=1e-6)
    assert restitution(ALPHA) == pytest.approx(0.963514, abs=1e-6)


def test_no_uplift_below_g_tan_alpha():
    acc = sample(ramped_sine(0.95 * THRESHOLD, 1.0), 5.0)
    result = simulate_rocking(B, H, acc, 0.001)
    assert not result.uplift and not result.overturned and result.max_tilt_rad == 0.0


def test_uplift_starts_exactly_above_g_tan_alpha():
    # A linear ramp a(t) = t m/s³ crosses g·tan(α) at t = 1.549 s.
    acc = sample(lambda t: t, 3.0)
    result = simulate_rocking(B, H, acc, 0.001)
    assert result.uplift_time_s == pytest.approx(THRESHOLD, abs=0.002)


def test_constant_acceleration_above_threshold_overturns():
    # Under a sustained a > g·tan(α) the tilted block has no restoring moment: it falls.
    acc = sample(lambda t: 1.2 * THRESHOLD, 5.0)
    assert simulate_rocking(B, H, acc, 0.001).overturned


def test_short_pulse_rocks_but_does_not_overturn():
    # 2·g·tan(α) for 50 ms lifts the block, then it settles back (Housner's pulse case).
    acc = sample(lambda t: 2 * THRESHOLD if t < 0.05 else 0.0, 3.0)
    result = simulate_rocking(B, H, acc, 0.001)
    assert result.uplift and not result.overturned
    assert 0 < result.max_tilt_rad < ALPHA


def test_higher_frequency_needs_more_acceleration_to_overturn():
    # Housner's frequency (scale) effect: overturning is not just |a| > g·tan(α).
    at_1hz = simulate_rocking(B, H, sample(ramped_sine(5.0, 1.0), 5.0), 0.001)
    at_3hz = simulate_rocking(B, H, sample(ramped_sine(8.0, 3.0), 5.0), 0.001)
    assert at_1hz.overturned
    assert at_3hz.uplift and not at_3hz.overturned


def test_rocking_is_symmetric_in_sign():
    acc = sample(ramped_sine(3.0, 1.0), 4.0)
    plus = simulate_rocking(B, H, acc, 0.001)
    minus = simulate_rocking(B, H, [-a for a in acc], 0.001)
    assert plus.overturned == minus.overturned
    assert plus.max_tilt_rad == pytest.approx(minus.max_tilt_rad, rel=1e-9)


# --- verify(): status rules -------------------------------------------------------------

STRONG_X = FloorAcceleration.from_function(ramped_sine(5.0, 1.0), 5.0)  # along room +x
WEAK_X = FloorAcceleration.from_function(ramped_sine(1.0, 1.0), 5.0)


def stable(outcomes):
    calls = []

    def rerun(scale):
        calls.append(scale)
        return outcomes

    return rerun, calls


def test_agree_when_engine_and_analytic_match_and_mass_is_stable():
    obj = bookcase(yaw=math.pi / 2)  # depth axis along room x: the strong direction
    rerun, calls = stable({"obj_01": "tip"})
    [entry] = verify([obj], STRONG_X, {"obj_01": "tip"}, rerun)
    assert entry == {
        "objectId": "obj_01",
        "engine": "tip",
        "analytic": "tip",
        "massSensitivity": "stable",
        "status": "agree",
    }
    assert calls == [0.8, 1.2]


def test_disagreement_is_uncertain_with_note():
    rerun, _ = stable({"obj_01": "tip"})
    [entry] = verify([bookcase(yaw=math.pi / 2)], WEAK_X, {"obj_01": "tip"}, rerun)
    assert (entry["analytic"], entry["status"]) == ("no_tip", "uncertain")
    assert "disagree" in entry["note"]


@pytest.mark.parametrize(
    "light, heavy, expected",
    [
        ("no_tip", "tip", "flips_at_-20%"),
        ("tip", "no_tip", "flips_at_+20%"),
        ("no_tip", "no_tip", "flips_both"),
    ],
)
def test_mass_flip_makes_agreement_uncertain(light, heavy, expected):
    rerun = lambda scale: {"obj_01": light if scale < 1 else heavy}  # noqa: E731
    [entry] = verify([bookcase(yaw=math.pi / 2)], STRONG_X, {"obj_01": "tip"}, rerun)
    assert entry["analytic"] == "tip"
    assert (entry["massSensitivity"], entry["status"]) == (expected, "uncertain")


def test_without_rerun_mass_is_not_run_and_never_agree():
    [entry] = verify([bookcase(yaw=math.pi / 2)], STRONG_X, {"obj_01": True})
    assert (entry["engine"], entry["massSensitivity"], entry["status"]) == (
        "tip",
        "not_run",
        "uncertain",
    )


def test_only_tall_floor_standing_listed_objects_are_checked():
    objects = [
        bookcase("obj_01"),
        bookcase("obj_02", height=0.8),  # not tall
        bookcase("obj_03", base_y=0.5),  # on a stand, not on the floor
        bookcase("obj_04"),  # not in engine outcomes
    ]
    outcomes = {"obj_01": False, "obj_02": False, "obj_03": False}
    entries = verify(objects, WEAK_X, outcomes, lambda s: outcomes)
    assert [e["objectId"] for e in entries] == ["obj_01"]


def test_anchored_objects_are_no_tip_with_note():
    objects = [bookcase("obj_01", anchored="yes"), bookcase("obj_02")]
    outcomes = {"obj_01": "no_tip", "obj_02": "no_tip"}
    entries = verify(objects, STRONG_X, outcomes, lambda s: outcomes, anchored_ids=["obj_02"])
    assert [(e["analytic"], e["status"]) for e in entries] == [("no_tip", "agree")] * 2
    assert all(e["note"].startswith("Anchoring assumed") for e in entries)


def test_motion_is_projected_onto_object_axes_unless_worst_case():
    # Shaking along room x hits a yaw-0 bookcase across its 0.8 m width (threshold
    # 4.13 m/s²), not its 0.3 m depth, so 3 m/s² does not tip it. physics_shake's
    # worst-case direction applies the full 3 m/s² to the depth axis and it tips.
    motion = FloorAcceleration.from_function(ramped_sine(3.0, 1.0), 5.0)
    [projected] = verify([bookcase(yaw=0.0)], motion, {"obj_01": "no_tip"})
    [worst] = verify([bookcase(yaw=0.0)], motion, {"obj_01": "no_tip"}, worst_case_direction=True)
    assert projected["analytic"] == "no_tip"
    assert worst["analytic"] == "tip"


def test_azimuth_follows_room_x_toward_z():
    motion = FloorAcceleration.from_function(lambda t: 1.0, 0.002, azimuth_rad=math.pi / 2)
    assert motion.x[0] == pytest.approx(0.0, abs=1e-12) and motion.z[0] == 1.0


def test_bad_engine_outcome_is_rejected():
    with pytest.raises(ValueError, match="engine outcome"):
        verify([bookcase()], WEAK_X, {"obj_01": "fell"})


# --- With physics_shake ------------------------------------------------------------------


def fixture(name):
    return json.loads((CONTRACTS / "fixtures" / name).read_text(encoding="utf-8"))


def test_physics_shake_demo_room_is_checked_and_deterministic():
    room, request = fixture("demo-room.json"), fixture("earthquake.run-request.json")
    result = run_module("earthquake", room, request)
    from safetwin_sim.api import _resolve_scenario, load_module

    scenario = _resolve_scenario(load_module("earthquake"), request["scenario"])
    motion = floor_acceleration_from_physics_shake(scenario)
    outcomes = outcomes_from_events(result["events"], [o["id"] for o in room["objects"]])
    rerun = lambda scale: outcomes  # noqa: E731  physics_shake ignores mass

    entries = verify(room["objects"], motion, outcomes, rerun, worst_case_direction=True)
    assert entries == verify(room["objects"], motion, outcomes, rerun, worst_case_direction=True)
    by_id = {e["objectId"]: e for e in entries}
    assert sorted(by_id) == ["obj_01", "obj_06"]  # the only tall floor-standing objects
    # The dresser does not tip in either model.
    assert by_id["obj_06"]["status"] == "agree"
    # The bookshelf exceeds the quasi-static rule (2.22 > 1.55 m/s²), so physics_shake
    # tips it; the dynamic rocking model at 1.5 Hz rocks it without overturning. The
    # verifier reports that honestly instead of confirming the engine.
    assert (by_id["obj_01"]["engine"], by_id["obj_01"]["analytic"]) == ("tip", "no_tip")
    assert by_id["obj_01"]["status"] == "uncertain"
