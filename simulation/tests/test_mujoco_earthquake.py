"""Issue #55: the earthquake module on physics_mujoco (events, interventions, verifier,
poses.v2 export, cache)."""

import copy
import json
import math
import time
from pathlib import Path

import pytest

pytest.importorskip("mujoco")
pytest.importorskip("trimesh")

from jsonschema import Draft202012Validator  # noqa: E402
from referencing import Registry, Resource  # noqa: E402

from safetwin_sim import (  # noqa: E402
    InvalidRunRequestError,
    PhysicsMujocoInputError,
    api,  # noqa: E402
    get_poses,
    run_module,
)
from safetwin_sim.engines.physics_mujoco.room_run import (  # noqa: E402
    apply_interventions,
    run_physics_mujoco,
)

CONTRACTS = Path(__file__).resolve().parents[2] / "contracts"


def load(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def registry() -> Registry:
    paths = sorted((CONTRACTS / "schemas").glob("*.schema.json"))
    paths += sorted((CONTRACTS / "scene").glob("*.schema.json"))
    resources = []
    for path in paths:
        schema = load(path)
        resources.append((schema["$id"], Resource.from_contents(schema)))
    return Registry().with_resources(resources)


def errors(registry, path: Path, doc):
    validator = Draft202012Validator(load(path), registry=registry)
    return [f"{list(e.path)}: {e.message}" for e in validator.iter_errors(doc)]


ROOM = load(CONTRACTS / "fixtures" / "demo-room.json")
REQUEST = load(CONTRACTS / "fixtures" / "earthquake.run-request.mujoco.json")
RESULT_SCHEMA = CONTRACTS / "schemas" / "module-run-result.schema.json"
POSES_SCHEMA = CONTRACTS / "scene" / "poses.schema.json"


@pytest.fixture(scope="module")
def baseline():
    api._RUN_CACHE.clear()
    started = time.perf_counter()
    result = run_module("earthquake", ROOM, REQUEST, engine="physics_mujoco")
    return result, time.perf_counter() - started


@pytest.fixture(scope="module")
def anchored():
    request = {**REQUEST, "interventions": [{"type": "anchor_assumed", "objectId": "obj_01"}]}
    return run_module("earthquake", ROOM, request, engine="physics_mujoco")


def kinds(result, oid):
    return {e["event"] for e in result["events"] if e["objectId"] == oid}


# --- Result ---------------------------------------------------------------------------


def test_result_is_valid_and_reports_the_bookshelf_tip(registry, baseline):
    result, wall = baseline
    assert errors(registry, RESULT_SCHEMA, result) == []
    assert result["engine"] == "physics_mujoco" and result["source"] == "engine"
    assert result["scenario"] == {"id": "shake_training_medium_v1", "seed": 42}
    assert "tip" in kinds(result, "obj_01")
    blocked = [e for e in result["events"] if e["event"] == "path_obstructed"]
    assert {e["targetId"] for e in blocked} == set(result["summary"]["blockedRoutes"])
    assert result["summary"]["eventCount"] == len(result["events"])
    assert all(e["evidence"] == "engine_observed" for e in result["events"])
    assert wall < 60  # demo room, 3 runs (baseline + ±20% mass), box collision


def test_verifier_entries_for_tall_floor_objects(baseline):
    result, _ = baseline
    entries = {v["objectId"]: v for v in result["verification"]}
    assert set(entries) == {"obj_01", "obj_06"}  # bookshelf 1.9 m, dresser 1.2 m
    assert entries["obj_01"]["engine"] == "tip"
    assert all(v["massSensitivity"] != "not_run" for v in entries.values())


def test_anchoring_the_bookshelf_removes_its_tip(baseline, anchored, registry):
    assert errors(registry, RESULT_SCHEMA, anchored) == []
    assert kinds(baseline[0], "obj_01") & {"tip", "path_obstructed"}
    assert kinds(anchored, "obj_01") == set()
    entry = next(v for v in anchored["verification"] if v["objectId"] == "obj_01")
    assert entry["engine"] == "no_tip" and "Anchoring" in entry["note"]
    assert anchored["runId"] != baseline[0]["runId"]


# --- Poses ----------------------------------------------------------------------------


def test_poses_are_valid_and_consistent(registry, baseline):
    result, _ = baseline
    poses = get_poses(result["runId"])
    assert poses is not None and errors(registry, POSES_SCHEMA, poses) == []
    assert poses["runId"] == result["runId"] and poses["fps"] == result["playback"]["fps"] == 60
    assert result["playback"]["keyframesUrl"] == f"runs/{result['runId']}.poses.json"
    assert result["playback"]["format"] == "poses.v2"
    n = poses["frameCount"]
    assert n == 5 * 60 + 1 and poses["durationSec"] == pytest.approx((n - 1) / 60)
    assert len(poses["floor"]["positions"]) == 3 * n
    for track in poses["tracks"]:
        assert len(track["positions"]) == 3 * n and len(track["quaternions"]) == 4 * n
    assert len(json.dumps(poses)) < 2_000_000
    # Markers carry the run's events and severities.
    assert [(m["objectId"], m["event"], m["severity"]) for m in poses["markers"]] == [
        (e["objectId"], e["event"], e["severity"]) for e in result["events"]
    ]


def test_track_starts_at_the_object_transform(baseline):
    poses = get_poses(baseline[0]["runId"])
    track = next(t for t in poses["tracks"] if t["objectId"] == "obj_01")
    x, y, z = track["positions"][:3]
    assert (x, y, z) == pytest.approx(ROOM["objects"][0]["transform"]["position"], abs=0.01)
    qx, qy, qz, qw = track["quaternions"][:4]
    yaw = ROOM["objects"][0]["transform"]["rotation"][1]
    assert (qy, qw) == pytest.approx((math.sin(yaw / 2), math.cos(yaw / 2)), abs=0.01)
    # The bookshelf ends lying over.
    qx, qy, qz, qw = track["quaternions"][-4:]
    assert 1 - 2 * (qx * qx + qz * qz) < math.cos(math.radians(30))


# --- Determinism and cache ------------------------------------------------------------


def test_same_input_gives_the_same_result_and_poses(baseline):
    scenario = {**REQUEST["scenario"]}
    first = run_physics_mujoco(ROOM, scenario, [], mass_sensitivity=False)
    second = run_physics_mujoco(copy.deepcopy(ROOM), scenario, [], mass_sensitivity=False)
    assert first == second
    assert first[0]["runId"] == baseline[0]["runId"]


def test_cached_run_is_returned_without_recomputing(baseline, monkeypatch):
    from safetwin_sim.engines.physics_mujoco import room_run

    def boom(*args, **kwargs):
        raise AssertionError("not cached")

    monkeypatch.setattr(room_run, "run_physics_mujoco", boom)
    again = run_module("earthquake", ROOM, REQUEST, engine="physics_mujoco")
    assert again == baseline[0]


# --- Scenario and interventions --------------------------------------------------------


def test_preset_without_motion_uses_the_motion_preset():
    request = {"scenario": {"id": "shake_training_light_v1"}, "interventions": []}
    result = run_module("earthquake", ROOM, request, engine="physics_mujoco")
    assert result["engine"] == "physics_mujoco" and result["scenario"]["id"].endswith("light_v1")
    assert (
        result["runId"] != run_module("earthquake", ROOM, REQUEST, engine="physics_mujoco")["runId"]
    )


def test_unknown_scenario_without_motion_is_rejected():
    request = {
        "scenario": {
            "id": "custom",
            "label": "x",
            "durationSec": 3,
            "groundMotion": {
                "type": "synthetic_sine",
                "amplitudeM": 0.01,
                "frequencyHz": 1,
                "seed": 1,
            },
        },
        "interventions": [],
    }
    with pytest.raises(InvalidRunRequestError):
        run_module("earthquake", ROOM, request, engine="physics_mujoco")


def test_recorded_ground_is_not_supported_yet():
    scenario = copy.deepcopy(REQUEST["scenario"])
    scenario["motion"]["type"] = "recorded_ground"
    with pytest.raises(PhysicsMujocoInputError):
        run_physics_mujoco(ROOM, scenario, [], mass_sensitivity=False)


def test_default_engine_is_still_physics_shake():
    assert run_module("earthquake", ROOM, REQUEST)["engine"] == "physics_shake"


def test_interventions_change_the_twin():
    room = copy.deepcopy(ROOM)
    room["objects"][6]["attributes"] = {"mount": "wall"}
    twin, anchored = apply_interventions(
        room,
        [
            {"type": "anchor_assumed", "objectId": "obj_06"},
            {"type": "move_object", "objectId": "obj_01", "params": {"position": [1.0, 0, -1.0]}},
            {"type": "lower_heavy_items", "objectId": "obj_01"},
        ],
    )
    by_id = {o["id"]: o for o in twin["objects"]}
    assert anchored == {"obj_06", "obj_07"}  # obj_07 is wall-mounted
    assert by_id["obj_01"]["transform"]["position"] == [1.0, 0.0, -1.0]
    assert by_id["obj_01"]["physics"]["comHeightM"] == pytest.approx(0.4 * 1.9)
    assert ROOM["objects"][0]["transform"]["position"] == [1.85, 0.0, 1.9]  # input unchanged


def test_lower_heavy_items_is_stated_in_the_limitations():
    request = {**REQUEST, "interventions": [{"type": "lower_heavy_items", "objectId": "obj_01"}]}
    result = run_module("earthquake", ROOM, request, engine="physics_mujoco")
    assert any("lowest shelves" in text for text in result["summary"]["limitations"])


# --- Contact events ---------------------------------------------------------------------


def _obj(oid, label, size, x, yaw=0.0, mass=40):
    w, h, d = size
    return {
        "id": oid,
        "label": label,
        "dimensionsM": {"width": w, "height": h, "depth": d, "source": "user_measured"},
        "transform": {"position": [x, 0.0, 0.0], "rotation": [0, yaw, 0], "scale": [1, 1, 1]},
        "physics": {"massKg": mass, "anchored": "unknown", "mobility": "static"},
    }


@pytest.mark.parametrize("side_label, expected", [("bed", "on_bed"), ("dresser", "collide")])
def test_falling_wardrobe_lands_on_its_neighbour(side_label, expected):
    room = {
        "room": {"dimensionsM": {"width": 5, "length": 5, "height": 2.6}},
        "openings": [],
        "objects": [
            _obj("obj_01", "wardrobe", (0.6, 1.8, 0.25), 0.0, yaw=math.pi / 2),
            _obj("obj_02", side_label, (1.6, 0.5, 2.0), 1.2, mass=60),
            _obj("obj_03", side_label, (1.6, 0.5, 2.0), -1.2, mass=60),
        ],
    }
    scenario = copy.deepcopy(REQUEST["scenario"])
    scenario["motion"].update(peakFloorAccelG=0.8, azimuthDeg=0)
    result, _ = run_physics_mujoco(room, scenario, [], mass_sensitivity=False)
    hits = [e for e in result["events"] if e["event"] == expected]
    assert hits and hits[0]["objectId"] == "obj_01"
    assert hits[0]["targetId"] in {"obj_02", "obj_03"}
    assert "tip" in kinds(result, "obj_01")


def test_contacts_with_a_rug_are_not_collide_events():
    """#105: a toppling object that lands on a rug did not 'collide' with it."""
    rug = _obj("obj_02", "rug", (1.2, 0.01, 1.2), 0.9, mass=2)
    rug2 = _obj("obj_03", "rug", (1.2, 0.01, 1.2), -0.9, mass=2)
    room = {
        "room": {"dimensionsM": {"width": 5, "length": 5, "height": 2.6}},
        "openings": [],
        "objects": [_obj("obj_01", "wardrobe", (0.6, 1.8, 0.25), 0.0, yaw=math.pi / 2), rug, rug2],
    }
    scenario = copy.deepcopy(REQUEST["scenario"])
    scenario["motion"].update(peakFloorAccelG=0.8, azimuthDeg=0)
    result, _ = run_physics_mujoco(room, scenario, [], mass_sensitivity=False)
    assert "tip" in kinds(result, "obj_01")
    assert not [e for e in result["events"] if e["event"] == "collide"]


def test_coacd_budget_reaches_physics_prep(monkeypatch):
    """#105: offline builds pass a longer CoACD budget; live requests keep the default."""
    from safetwin_sim.engines.physics_mujoco import room_run

    seen = []
    real = room_run.prepare_room

    def spy(*args, **kwargs):
        seen.append(kwargs.get("budget_s"))
        return real(*args, **kwargs)

    monkeypatch.setattr(room_run, "prepare_room", spy)
    room = {
        "room": {"dimensionsM": {"width": 4, "length": 4, "height": 2.6}},
        "openings": [],
        "objects": [_obj("obj_01", "dresser", (0.8, 0.9, 0.45), 0.0)],
    }
    scenario = copy.deepcopy(REQUEST["scenario"])
    run_physics_mujoco(room, scenario, [], mass_sensitivity=False, coacd_budget_s=180.0)
    run_physics_mujoco(room, scenario, [], mass_sensitivity=False)
    assert seen == [180.0, None]
