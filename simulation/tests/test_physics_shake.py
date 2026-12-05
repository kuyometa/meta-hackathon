import copy
import json
import math
from pathlib import Path

import pytest

from safetwin_sim import (
    PhysicsShakeInputError,
    ground_motion_from_scenario,
    run_physics_shake,
)
from safetwin_sim.engines import physics_shake as ps

FIXTURES = Path(__file__).parent / "fixtures"


def moderate(seed: int = 42) -> dict:
    return {
        "id": "shake_training_medium_v1",
        "label": "Moderate training shake",
        "durationSec": 5,
        "groundMotion": {
            "type": "synthetic_sine",
            "amplitudeM": 0.025,
            "frequencyHz": 1.5,
            "seed": seed,
        },
    }


@pytest.fixture
def room() -> dict:
    return json.loads((FIXTURES / "demo_room.json").read_text(encoding="utf-8"))


def events_of(result: dict, object_id: str) -> list:
    return [e["event"] for e in result["events"] if e["objectId"] == object_id]


def test_bookshelf_tips_and_blocks_door_in_moderate_shake(room):
    result = run_physics_shake(room, moderate())

    assert events_of(result, "obj_01") == ["tip", "path_obstructed"]
    blocked = [e for e in result["events"] if e["event"] == "path_obstructed"]
    assert blocked[0]["targetId"] == "door_01"
    assert blocked[0]["severity"] == "high"
    assert result["summary"]["blockedRoutes"] == ["door_01"]


def test_anchor_assumed_keeps_bookshelf_still_and_door_clear(room):
    result = run_physics_shake(room, moderate(), [{"type": "anchor_assumed", "objectId": "obj_01"}])

    assert events_of(result, "obj_01") == []
    assert result["summary"]["blockedRoutes"] == []
    assert result["interventions"] == [{"type": "anchor_assumed", "objectId": "obj_01"}]


def test_anchored_yes_objects_never_move(room):
    result = run_physics_shake(room, moderate())
    assert events_of(result, "obj_07") == []


def test_elevated_tv_reports_fall_and_dresser_wobbles(room):
    result = run_physics_shake(room, moderate())
    assert events_of(result, "obj_03") == ["fall"]
    assert events_of(result, "obj_06") == ["wobble"]
    assert events_of(result, "obj_02") == []  # low, deep TV stand stays put


def test_same_input_and_seed_give_identical_output(room):
    first = run_physics_shake(copy.deepcopy(room), moderate())
    second = run_physics_shake(copy.deepcopy(room), moderate())
    assert json.dumps(first, sort_keys=True) == json.dumps(second, sort_keys=True)


def test_seed_changes_phase_and_run_id(room):
    a = run_physics_shake(room, moderate(seed=42))
    b = run_physics_shake(room, moderate(seed=7))
    assert a["runId"] != b["runId"]
    assert ground_motion_from_scenario(moderate(42)).phase_rad != pytest.approx(
        ground_motion_from_scenario(moderate(7)).phase_rad
    )


def test_result_has_module_run_result_shape(room):
    result = run_physics_shake(room, moderate())
    assert set(result) == {
        "runId",
        "moduleId",
        "engine",
        "source",
        "scenario",
        "interventions",
        "events",
        "findings",
        "playback",
        "summary",
    }
    assert result["engine"] == "physics_shake"
    assert result["source"] == "engine"
    assert result["scenario"] == {"id": "shake_training_medium_v1", "seed": 42}
    assert result["summary"]["eventCount"] == len(result["events"])
    assert result["summary"]["limitations"]
    times = [e["timeSec"] for e in result["events"]]
    assert times == sorted(times)
    for event in result["events"]:
        assert event["evidence"] == "engine_observed"
        assert event["event"] in {"wobble", "slide", "tip", "fall", "path_obstructed"}
        assert 0 <= event["timeSec"] <= 5
    json.dumps(result)  # JSON-serialisable


def test_tip_happens_once_ground_acceleration_exceeds_threshold(room):
    motion = ground_motion_from_scenario(moderate())
    assert motion.peak_acceleration == pytest.approx(0.025 * (3 * math.pi) ** 2)
    tip = next(e for e in run_physics_shake(room, moderate())["events"] if e["event"] == "tip")
    threshold = ps.G * 0.3 / 1.9
    assert abs(motion.acceleration(tip["timeSec"])) > threshold
    assert all(
        abs(motion.acceleration(round(i * ps.TIME_STEP_S, 2))) <= threshold
        for i in range(int(round(tip["timeSec"] / ps.TIME_STEP_S)))
    )


def test_low_wide_block_slides_instead_of_tipping():
    crate = {
        "id": "obj_crate",
        "transform": {"position": [0, 0, 0], "rotation": [0, 0, 0]},
        "dimensionsM": {"width": 1.0, "height": 0.4, "depth": 1.0},
        "physics": {"anchored": "no"},
    }
    strong = moderate()
    strong["groundMotion"]["amplitudeM"] = 0.06  # peak ≈ 5.3 m/s² > μg ≈ 3.9 m/s²
    result = run_physics_shake({"objects": [crate], "openings": []}, strong)
    assert [e["event"] for e in result["events"]] == ["slide"]


def test_move_object_away_from_door_clears_route(room):
    moved = {
        "type": "move_object",
        "objectId": "obj_01",
        "params": {"position": [1.85, 0.0, -1.0], "rotation": [0, -1.5708, 0]},
    }
    result = run_physics_shake(room, moderate(), [moved])
    assert events_of(result, "obj_01") == ["tip"]
    assert result["summary"]["blockedRoutes"] == []


def test_landing_footprint_follows_front_direction():
    block = ps._Block("b", 0.8, 1.9, 0.3, (1.85, 0.0, 1.9), -math.pi / 2, False)
    rect = ps.landing_footprint(block)
    # front faces -x: lands from the front face (x = 1.7) out to x = 1.7 - 1.9
    assert rect.x1 == pytest.approx(1.7)
    assert rect.x0 == pytest.approx(-0.2)
    assert rect.z0 == pytest.approx(1.5)
    assert rect.z1 == pytest.approx(2.3)


@pytest.mark.parametrize(
    "mutate, message",
    [
        (lambda s: s.pop("groundMotion"), "groundMotion"),
        (lambda s: s["groundMotion"].update(type="recorded"), "unsupported"),
        (lambda s: s["groundMotion"].update(seed=-1), "seed"),
        (lambda s: s["groundMotion"].update(amplitudeM=0), "amplitudeM"),
        (lambda s: s.update(durationSec="5"), "durationSec"),
    ],
)
def test_invalid_scenarios_are_rejected(room, mutate, message):
    scenario = moderate()
    mutate(scenario)
    with pytest.raises(PhysicsShakeInputError, match=message):
        run_physics_shake(room, scenario)


def test_missing_dimensions_are_rejected(room):
    room["objects"][0]["dimensionsM"]["depth"] = None
    with pytest.raises(PhysicsShakeInputError, match="depth"):
        run_physics_shake(room, moderate())
