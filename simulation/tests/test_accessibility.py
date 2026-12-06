"""Accessibility ``reach_and_path`` (#176) against the #175 contract fixtures."""

import copy
import json
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator
from referencing import Registry, Resource

from safetwin_sim import api
from safetwin_sim.engines import reach_and_path as rp

CONTRACTS = Path(__file__).resolve().parents[2] / "contracts"
DEMO = CONTRACTS / "fixtures" / "demo-v3"
FIXTURE_PAIRS = [
    ("accessibility.run-request.baseline.json", "accessibility.run.baseline.json"),
    ("accessibility.run-request.fixed.json", "accessibility.run.fixed.json"),
]
needs_fixtures = pytest.mark.skipif(
    not (DEMO / "accessibility.run.baseline.json").is_file(),
    reason="the #175 Accessibility fixtures are not on this branch yet",
)


def load(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def registry() -> Registry:
    resources = []
    for path in sorted((CONTRACTS / "schemas").glob("*.schema.json")):
        schema = load(path)
        resources.append((schema["$id"], Resource.from_contents(schema)))
    return Registry().with_resources(resources)


def errors(registry, name, doc):
    schema = load(CONTRACTS / "schemas" / name)
    return [e.message for e in Draft202012Validator(schema, registry=registry).iter_errors(doc)]


ROOM = load(DEMO / "room-session.json")


def run(interventions=(), room=ROOM):
    return api.run_module(
        "accessibility", room, {"profile": {}, "interventions": list(interventions)}
    )


def rules(result):
    return [(f["objectId"], f["rule"], f["severity"]) for f in result["findings"]]


def test_module_json_validates_and_matches_hub_summary(registry):
    module = api.load_module("accessibility")
    assert errors(registry, "safety-module.schema.json", module) == []
    hub = next(
        (
            m
            for m in load(CONTRACTS / "fixtures" / "modules.json")["modules"]
            if m["id"] == "accessibility"
        ),
        None,
    )
    if hub is None or hub.get("status") == "coming_soon":
        pytest.skip("modules.json on this branch predates #175")
    if hub.get("status") == "beta" and module["status"] == "available":  # main before #179
        hub = {**hub, "status": "available", "title": module["title"]}
    assert {k: module[k] for k in hub} == hub


def test_rule_params_match_engine_constants():
    params = {r["id"]: r["params"] for r in api.load_module("accessibility")["hazardRules"]}
    assert params["door_too_narrow"]["minWidthM"] == rp.DOOR_MIN_WIDTH_M
    assert params["door_approach_space"]["minDepthM"] == rp.APPROACH_DEPTH_M
    assert params["target_approach_blocked"]["slotWidthM"] == rp.SLOT_WIDTH_M
    assert params["target_approach_blocked"]["slotDepthM"] == rp.SLOT_DEPTH_M
    assert params["no_turning_space"]["diameterM"] == rp.TURNING_DIAMETER_M
    assert params["out_of_seated_reach"]["maxReachM"] == rp.SEATED_REACH_M


@needs_fixtures
@pytest.mark.parametrize("request_name, result_name", FIXTURE_PAIRS)
def test_reproduces_the_contract_fixture(registry, request_name, result_name):
    expected = load(DEMO / result_name)
    result = api.run_module("accessibility", ROOM, load(DEMO / request_name))
    assert errors(registry, "module-run-result.schema.json", result) == []
    if expected["runId"].startswith(
        "run_accessibility_demo"
    ):  # placeholder id before #175's update
        expected = {**expected, "runId": result["runId"]}
    assert {**result, "source": "cached_run"} == expected


def test_demo_v3_geometry():
    m = rp.measure(ROOM)
    (door,) = m["doors"]
    assert door["approachDepthM"] == pytest.approx(1.129, abs=1e-3)
    assert door["approachBlockerId"] == "obj_03"
    desk, bed = m["targets"]
    assert (desk["side"], desk["blockerId"]) == ("-x", "obj_06") and desk["freeSlotM"] < 0.76
    assert bed["side"] == "+x" and bed["freeSlotM"] == pytest.approx(1.0, abs=0.01)
    assert m["turningDiameterM"] >= 1.5


def test_baseline_and_fixed_findings():
    assert rules(run()) == [
        ("obj_03", "door_approach_space", "medium"),
        ("obj_06", "target_approach_blocked", "medium"),
        ("obj_01", "out_of_seated_reach", "low"),
    ]
    moved = [
        {"type": "move_object", "objectId": "obj_06"},
        {"type": "move_object", "objectId": "obj_03"},
    ]
    assert rules(run(moved)) == [("obj_01", "out_of_seated_reach", "low")]


def test_narrow_door_and_no_turning_space():
    room = copy.deepcopy(ROOM)
    room["openings"][0]["widthM"] = 0.7
    room["objects"].append(
        {
            "id": "obj_99",
            "label": "table",
            "transform": {"position": [0.0, 0.0, 0.3], "rotation": [0, 0, 0], "scale": [1, 1, 1]},
            "dimensionsM": {"width": 1.2, "height": 0.75, "depth": 0.8, "source": "user_confirmed"},
            "physics": {"massKg": 20, "anchored": "unknown", "mobility": "static"},
        }
    )
    found = {f["rule"] for f in run(room=room)["findings"]}
    assert {"door_too_narrow", "no_turning_space"} <= found


def test_rug_and_curtain_are_not_obstacles():
    obstacles = {o["id"] for o in rp.measure(ROOM)["obstacles"]}
    assert "obj_07" not in obstacles and "obj_09" not in obstacles  # rug, curtain
    assert "obj_10" not in obstacles  # the skateboard on the shelf is off the floor


def test_same_input_gives_the_same_run_id():
    assert run()["runId"] == run()["runId"]


def test_routes_on_demo_v3():
    base = {r["id"]: r for r in run()["routes"]}
    assert list(base) == ["route_bed", "route_desk"]
    assert base["route_bed"]["status"] == "clear" and base["route_bed"]["blockedBy"] is None
    assert base["route_desk"]["status"] == "blocked" and base["route_desk"]["blockedBy"] == "obj_06"
    assert base["route_bed"]["points"][0] == [1.5, 1.05]  # just inside door_01
    assert base["route_bed"]["points"][-1] == pytest.approx([-0.38, -0.14], abs=0.01)
    moved = [
        {"type": "move_object", "objectId": "obj_06"},
        {"type": "move_object", "objectId": "obj_03"},
    ]
    fixed = {r["id"]: r for r in run(moved)["routes"]}
    assert {r["status"] for r in fixed.values()} == {"clear"}


def test_route_points_stay_clear_of_grown_obstacles():
    from safetwin_sim.engines.reach_and_path import ROUTE_WIDTH_M, _footprint, _obstacle

    rects = [_footprint(o) for o in ROOM["objects"] if _obstacle(o)]
    for route in run()["routes"]:
        for (x0, z0), (x1, z1) in zip(route["points"], route["points"][1:]):
            for t in [i / 50 for i in range(51)]:
                x, z = x0 + (x1 - x0) * t, z0 + (z1 - z0) * t
                for r in rects:
                    assert rp._distance(r, x, z) >= ROUTE_WIDTH_M / 2 - 0.05
