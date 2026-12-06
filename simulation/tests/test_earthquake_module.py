import copy
import json
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator
from referencing import Registry, Resource

from safetwin_sim import (
    InvalidRunRequestError,
    UnknownModuleError,
    list_module_ids,
    load_module,
    run_module,
)
from safetwin_sim.engines import physics_shake as ps

CONTRACTS = Path(__file__).resolve().parents[2] / "contracts"


@pytest.fixture(scope="module")
def registry() -> Registry:
    resources = []
    for path in sorted((CONTRACTS / "schemas").glob("*.schema.json")):
        schema = json.loads(path.read_text(encoding="utf-8"))
        Draft202012Validator.check_schema(schema)
        resources.append((schema["$id"], Resource.from_contents(schema)))
    return Registry().with_resources(resources)


def validator(registry: Registry, name: str) -> Draft202012Validator:
    schema = json.loads((CONTRACTS / "schemas" / name).read_text(encoding="utf-8"))
    return Draft202012Validator(schema, registry=registry)


def fixture(name: str):
    return json.loads((CONTRACTS / "fixtures" / name).read_text(encoding="utf-8"))


def errors(registry, name, doc):
    return [e.message for e in validator(registry, name).iter_errors(doc)]


# --- module.json --------------------------------------------------------------------------


def test_earthquake_module_is_discoverable():
    assert list_module_ids() == ["accessibility", "child_safety", "earthquake"]
    with pytest.raises(UnknownModuleError):
        load_module("fire")
    with pytest.raises(UnknownModuleError):
        load_module("../earthquake")


def test_module_json_validates_against_contract(registry):
    assert errors(registry, "safety-module.schema.json", load_module("earthquake")) == []


def test_module_json_matches_hub_summary():
    hub = next(m for m in fixture("modules.json")["modules"] if m["id"] == "earthquake")
    module = load_module("earthquake")
    assert {k: module[k] for k in hub} == hub
    assert module["engine"] == "physics_shake"
    assert [s["label"] for s in module["scenarios"]] == [
        "Light training shake",
        "Moderate training shake",
        "Strong training shake",
    ]
    assert {"anchor_assumed", "move_object", "lower_heavy_items"} <= set(module["interventions"])
    assert module["agent"]["outputSchema"] == "SafetyAnalysis.v1"
    assert "magnitude" not in json.dumps(module["scenarios"]).lower()


def test_hazard_rule_params_match_engine_constants():
    params = {r["id"]: r.get("params", {}) for r in load_module("earthquake")["hazardRules"]}
    assert params["tip_free_standing"]["g"] == ps.G
    assert params["slide_free_standing"]["frictionCoefficient"] == ps.FRICTION_COEFFICIENT
    assert params["wobble"]["wobbleFraction"] == ps.WOBBLE_FRACTION
    assert params["fall_from_height"]["floorToleranceM"] == ps.FLOOR_LEVEL_TOLERANCE_M
    assert params["exit_obstructed"]["approachDepthM"] == ps.APPROACH_DEPTH_M


# --- run_module -----------------------------------------------------------------------


def test_run_module_reproduces_contract_run_fixture(registry):
    result = run_module(
        "earthquake", fixture("demo-room.json"), fixture("earthquake.run-request.json")
    )
    expected = fixture("earthquake.run.json")
    assert errors(registry, "module-run-result.schema.json", result) == []
    for key in ("moduleId", "engine", "scenario", "interventions", "events", "findings", "summary"):
        assert result[key] == expected[key], key
    assert result["source"] == "engine"  # the fixture is labelled deterministic_demo


def test_run_module_reproduces_compare_fixture_with_anchor(registry):
    compare = fixture("earthquake.compare.json")
    request = fixture("earthquake.run-request.json")
    request["interventions"] = compare["withInterventions"]["interventions"]
    result = run_module("earthquake", fixture("demo-room.json"), request)
    assert errors(registry, "module-run-result.schema.json", result) == []
    assert result["events"] == compare["withInterventions"]["events"]
    assert result["summary"]["blockedRoutes"] == []


def test_preset_id_alone_is_completed_from_module(registry):
    request = fixture("earthquake.run-request.json")
    request["scenario"] = {"id": "shake_training_strong_v1", "label": "Strong", "durationSec": 5}
    result = run_module("earthquake", fixture("demo-room.json"), request)
    assert errors(registry, "module-run-result.schema.json", result) == []
    assert result["scenario"] == {"id": "shake_training_strong_v1", "seed": 42}
    assert "door_01" in result["summary"]["blockedRoutes"]


def test_light_shake_moves_less_than_strong():
    room = fixture("demo-room.json")
    counts = {}
    for preset in ("shake_training_light_v1", "shake_training_strong_v1"):
        request = {"apiVersion": "v1", "sessionId": "s", "profile": {}, "interventions": [],
                   "scenario": {"id": preset, "label": preset, "durationSec": 5}}  # fmt: skip
        counts[preset] = len(run_module("earthquake", room, request)["events"])
    assert counts["shake_training_light_v1"] < counts["shake_training_strong_v1"]


def test_unmodelled_interventions_are_stated_in_limitations(registry):
    request = fixture("earthquake.run-request.json")
    request["interventions"] = [{"type": "keep_exit_clear", "objectId": None}]
    result = run_module("earthquake", fixture("demo-room.json"), request)
    assert errors(registry, "module-run-result.schema.json", result) == []
    assert result["summary"]["limitations"][-1] == (
        "Interventions not modelled by this engine version: keep_exit_clear."
    )


def test_interventions_outside_module_are_rejected():
    request = fixture("earthquake.run-request.json")
    request["interventions"] = [{"type": "cover_socket", "objectId": "obj_07"}]
    with pytest.raises(InvalidRunRequestError, match="cover_socket"):
        run_module("earthquake", fixture("demo-room.json"), request)


def test_unknown_scenario_without_ground_motion_is_rejected():
    request = fixture("earthquake.run-request.json")
    request["scenario"] = {"id": "shake_magnitude_7", "label": "x", "durationSec": 5}
    with pytest.raises(InvalidRunRequestError, match="not a preset"):
        run_module("earthquake", fixture("demo-room.json"), request)
    request.pop("scenario")
    with pytest.raises(InvalidRunRequestError, match="needs a scenario"):
        run_module("earthquake", fixture("demo-room.json"), request)


def test_run_module_is_deterministic_and_does_not_mutate_inputs():
    room, request = fixture("demo-room.json"), fixture("earthquake.run-request.json")
    room_before, request_before = copy.deepcopy(room), copy.deepcopy(request)
    first = run_module("earthquake", room, request)
    assert json.dumps(first, sort_keys=True) == json.dumps(
        run_module("earthquake", room, request), sort_keys=True
    )
    assert room == room_before and request == request_before
