import json
import math
from pathlib import Path

import pytest

from safetwin_sim import run_physics_shake
from safetwin_sim.playback import KEYFRAME_RATE_HZ, build_scene, quat_rotate

FIXTURES = Path(__file__).parent / "fixtures"
SCENARIO = {
    "id": "shake_training_medium_v1",
    "label": "Moderate training shake",
    "durationSec": 5,
    "groundMotion": {"type": "synthetic_sine", "amplitudeM": 0.025, "frequencyHz": 1.5, "seed": 42},
}


@pytest.fixture
def room() -> dict:
    return json.loads((FIXTURES / "demo_room.json").read_text(encoding="utf-8"))


@pytest.fixture
def scene(room) -> dict:
    return build_scene(room, SCENARIO, run_physics_shake(room, SCENARIO))


def track(scene: dict, object_id: str) -> dict:
    return next(t for t in scene["tracks"] if t["objectId"] == object_id)


def test_scene_header_and_shake_match_engine_signal(scene):
    assert scene["version"] == "scene.v1"
    shake = scene["groundShake"]
    assert shake["axis"] == [1.0, 0.0, 0.0]
    assert shake["rampSec"] == pytest.approx(3.0)
    assert 0 <= shake["phaseRad"] < 2 * math.pi
    assert shake["seed"] == 42


def test_one_track_per_moving_event_and_one_marker_per_event(scene):
    assert {(t["objectId"], t["event"]) for t in scene["tracks"]} == {
        ("obj_01", "tip"),
        ("obj_03", "fall"),
        ("obj_06", "wobble"),
    }
    assert [m["event"] for m in scene["markers"]] == ["fall", "tip", "path_obstructed", "wobble"]


def test_tracks_start_at_marker_onset_and_respect_rate(scene):
    onset = {(m["objectId"], m["event"]): m["timeSec"] for m in scene["markers"]}
    for t in scene["tracks"]:
        times = [k["t"] for k in t["keyframes"]]
        assert times[0] == onset[(t["objectId"], t["event"])]
        assert times == sorted(times)
        gaps = [b - a for a, b in zip(times, times[1:])]
        assert min(gaps) >= 1 / KEYFRAME_RATE_HZ - 1e-3


def test_tip_lands_when_path_is_obstructed_and_lies_toward_front(scene):
    tip = track(scene, "obj_01")["keyframes"]
    path = next(m for m in scene["markers"] if m["event"] == "path_obstructed")
    assert tip[-1]["t"] == path["timeSec"]
    first, last = tip[0], tip[-1]
    assert first["position"] == [1.85, 0.0, 1.9]
    # the bookshelf faces -x; after tipping, its local up axis points along -x
    up = quat_rotate(tuple(last["quaternion"]), (0.0, 1.0, 0.0))
    assert up == pytest.approx((-1.0, 0.0, 0.0), abs=1e-3)
    assert last["position"] == pytest.approx([1.7, 0.15, 1.9], abs=1e-3)


def test_fall_ends_on_floor(scene):
    last = track(scene, "obj_03")["keyframes"][-1]
    assert last["position"][1] == pytest.approx(0.04, abs=1e-3)  # half the TV depth


def test_wobble_returns_to_rest(scene):
    frames = track(scene, "obj_06")["keyframes"]
    assert frames[-1]["position"] == frames[0]["position"]
    assert frames[-1]["quaternion"] == frames[0]["quaternion"]


def test_unit_quaternions_and_budget(scene):
    for t in scene["tracks"]:
        for k in t["keyframes"]:
            assert sum(c * c for c in k["quaternion"]) == pytest.approx(1.0, abs=1e-3)
    assert len(json.dumps(scene)) <= 50_000


def test_anchored_bookshelf_has_no_track(room):
    interventions = [{"type": "anchor_assumed", "objectId": "obj_01"}]
    result = run_physics_shake(room, SCENARIO, interventions)
    scene = build_scene(room, SCENARIO, result)
    assert "obj_01" not in {t["objectId"] for t in scene["tracks"]}


def test_deterministic(room):
    a = build_scene(room, SCENARIO, run_physics_shake(room, SCENARIO))
    b = build_scene(room, SCENARIO, run_physics_shake(room, SCENARIO))
    assert json.dumps(a, sort_keys=True) == json.dumps(b, sort_keys=True)


# --- Contract (contracts/scene, scene.v1) ---------------------------------------------

CONTRACTS = Path(__file__).resolve().parents[2] / "contracts"


def _contract(path: str):
    return json.loads((CONTRACTS / path).read_text(encoding="utf-8"))


def test_generator_reproduces_contract_fixture_and_validates():
    from jsonschema import Draft202012Validator
    from referencing import Registry, Resource

    room = _contract("fixtures/demo-room.json")
    request = _contract("fixtures/earthquake.run-request.json")
    run = _contract("fixtures/earthquake.run.json")
    result = run_physics_shake(
        room, request["scenario"], request["interventions"], run_id=run["runId"]
    )
    scene = build_scene(room, request["scenario"], result)

    assert scene == _contract("scene/fixtures/earthquake.playback.json")

    schemas = [_contract(f"schemas/{p.name}") for p in (CONTRACTS / "schemas").glob("*.json")]
    playback_schema = _contract("scene/playback.schema.json")
    registry = Registry().with_resources(
        (s["$id"], Resource.from_contents(s)) for s in [*schemas, playback_schema]
    )
    errors = list(Draft202012Validator(playback_schema, registry=registry).iter_errors(scene))
    assert errors == []
