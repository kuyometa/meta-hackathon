"""Child Safety ``static_rules`` (#166) against the #165 contract fixtures."""

import copy
import json
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator
from referencing import Registry, Resource

from safetwin_sim import api
from safetwin_sim.engines import static_rules as sr

CONTRACTS = Path(__file__).resolve().parents[2] / "contracts"
DEMO = CONTRACTS / "fixtures" / "demo-v3"
FIXTURE_PAIRS = [
    ("child_safety.run-request.baseline.json", "child_safety.run.baseline.json"),
    ("child_safety.run-request.fixed.json", "child_safety.run.fixed.json"),
]
needs_fixtures = pytest.mark.skipif(
    not (DEMO / "child_safety.run.baseline.json").is_file(),
    reason="the #165 Child Safety fixtures are not on this branch yet",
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


def run(request):
    return api.run_module("child_safety", ROOM, request)


# --- module.json -----------------------------------------------------------------------


def test_module_json_validates_and_matches_hub_summary(registry):
    module = api.load_module("child_safety")
    assert errors(registry, "safety-module.schema.json", module) == []
    hub = next(
        m
        for m in load(CONTRACTS / "fixtures" / "modules.json")["modules"]
        if m["id"] == "child_safety"
    )
    if hub.get("status") == "coming_soon":
        pytest.skip("modules.json on this branch predates #165")
    if hub.get("status") == "beta" and module["status"] == "available":  # main before #179
        hub = {**hub, "status": "available", "title": module["title"]}
    assert {k: module[k] for k in hub} == hub


def test_rule_params_match_engine_constants():
    params = {r["id"]: r["params"] for r in api.load_module("child_safety")["hazardRules"]}
    assert params["tall_furniture_unanchored"]["minHeightM"] == sr.TALL_FURNITURE_M
    assert params["object_on_tall_furniture"]["topToleranceM"] == sr.TOP_TOLERANCE_M
    assert params["climbable_near_window"]["maxHeightM"] == sr.CLIMBABLE_MAX_M
    assert params["climbable_near_window"]["maxDistanceM"] == sr.WINDOW_DISTANCE_M


# --- The #165 fixtures -------------------------------------------------------------------


@needs_fixtures
@pytest.mark.parametrize("request_name, result_name", FIXTURE_PAIRS)
def test_reproduces_the_contract_fixture(registry, request_name, result_name):
    expected = load(DEMO / result_name)
    result = run(load(DEMO / request_name))
    assert errors(registry, "module-run-result.schema.json", result) == []
    # identical except ``source``: fixtures are served as stored runs (cached_run)
    assert {**result, "source": "cached_run"} == expected
    assert result["source"] == "engine"


def test_baseline_findings_on_demo_v3():
    result = run({"profile": {"childAgeYears": 3}, "scenario": None, "interventions": []})
    assert [(f["objectId"], f["rule"], f["severity"]) for f in result["findings"]] == [
        ("obj_01", "tall_furniture_unanchored", "high"),
        ("obj_10", "object_on_tall_furniture", "medium"),
        ("obj_04", "climbable_near_window", "medium"),
        ("obj_05", "climbable_near_window", "medium"),
    ]
    assert result["events"] == [] and result["summary"]["findingCount"] == 4
    assert result["playback"]["keyframesUrl"] is None


def test_anchoring_and_moving_drop_their_findings():
    request = {
        "profile": {"childAgeYears": 3},
        "interventions": [
            {"type": "anchor_assumed", "objectId": "obj_01"},
            {"type": "move_object", "objectId": "obj_04"},
        ],
    }
    ids = {(f["objectId"], f["rule"]) for f in run(request)["findings"]}
    assert ids == {
        ("obj_10", "object_on_tall_furniture"),  # still on top of the (anchored) shelf
        ("obj_05", "climbable_near_window"),
    }


def test_object_on_top_without_supported_by_is_found_by_height():
    room = copy.deepcopy(ROOM)
    board = next(o for o in room["objects"] if o["id"] == "obj_10")
    board["attributes"].pop("supportedBy")
    result = sr.run_static_rules(room, {"childAgeYears": 3})
    assert ("obj_10", "object_on_tall_furniture") in {
        (f["objectId"], f["rule"]) for f in result["findings"]
    }


def test_a_window_opening_takes_precedence_over_the_curtain():
    room = copy.deepcopy(ROOM)
    room["objects"] = [o for o in room["objects"] if o["label"] != "curtain"]
    room["openings"].append(
        {"id": "window_01", "kind": "window", "position": [-1.5, 1.0, 1.5], "widthM": 1.2}
    )
    # the window is now on the +z wall at x -1.5: no chair is near it
    findings = sr.run_static_rules(room, {"childAgeYears": 3})["findings"]
    assert not [f for f in findings if f["rule"] == "climbable_near_window"]


def test_same_input_gives_the_same_run_id():
    request = {"profile": {"childAgeYears": 3}, "interventions": []}
    assert run(request)["runId"] == run(copy.deepcopy(request))["runId"]


@pytest.mark.parametrize("profile", [{}, {"childAgeYears": 13}, {"childAgeYears": "3"}])
def test_profile_child_age_is_required_and_checked(profile):
    with pytest.raises(api.InvalidRunRequestError):
        run({"profile": profile, "interventions": []})


def test_unmodelled_interventions_are_stated():
    request = {"profile": {"childAgeYears": 3}, "interventions": [{"type": "cover_socket"}]}
    assert any("cover_socket" in line for line in run(request)["summary"]["limitations"])
