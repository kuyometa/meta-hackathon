"""Issue #96: the scanned demo room's generated engine fixtures are valid and current."""

import importlib.util
import json
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator
from referencing import Registry, Resource

SIM = Path(__file__).resolve().parents[1]
CONTRACTS = SIM.parent / "contracts"
ROOM_DIR = CONTRACTS / "fixtures" / "scanned-room"
POSES_DIR = CONTRACTS / "scene" / "fixtures" / "scanned-room"

FILES = {
    ROOM_DIR / "earthquake.compare.shake.json": "schemas/comparison-result.schema.json",
    ROOM_DIR / "earthquake.run.mujoco.json": "schemas/module-run-result.schema.json",
    ROOM_DIR / "earthquake.compare.mujoco.json": "schemas/comparison-result.schema.json",
    POSES_DIR / "earthquake.poses.json": "scene/poses.schema.json",
    POSES_DIR / "earthquake.anchored.poses.json": "scene/poses.schema.json",
}


def load(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def registry() -> Registry:
    paths = sorted((CONTRACTS / "schemas").glob("*.schema.json"))
    paths += sorted((CONTRACTS / "scene").glob("*.schema.json"))
    return Registry().with_resources(
        (load(p)["$id"], Resource.from_contents(load(p))) for p in paths
    )


@pytest.fixture(scope="module")
def script():
    spec = importlib.util.spec_from_file_location(
        "make_scanned_fixtures", SIM / "scripts" / "make_scanned_fixtures.py"
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.mark.parametrize("path, schema", sorted(FILES.items()), ids=lambda v: Path(v).name)
def test_fixture_is_valid(registry, path, schema):
    validator = Draft202012Validator(load(CONTRACTS / schema), registry=registry)
    doc = load(path)
    assert [e.message for e in validator.iter_errors(doc)] == []
    if schema.startswith("scene"):
        n = doc["frameCount"]
        assert len(doc["floor"]["positions"]) == 3 * n
        assert all(len(t["positions"]) == 3 * n for t in doc["tracks"])
        assert path.stat().st_size < 2_000_000


def test_shake_compare_equals_run_module_output(script):
    room = load(ROOM_DIR / "room.json")
    request = load(CONTRACTS / "fixtures" / "earthquake.run-request.json")
    base = script.run(room, request, [], "physics_shake")
    anchored = [{"type": "anchor_assumed", "objectId": "obj_01"}]
    after = script.run(room, request, anchored, "physics_shake")
    stored = load(ROOM_DIR / "earthquake.compare.shake.json")
    assert stored == script.compare(script.as_fixture(base), script.as_fixture(after), room)
    assert {e["event"] for e in stored["diff"]["removedEvents"]} == {"tip", "path_obstructed"}


def test_mujoco_story_in_the_stored_runs():
    doc = load(ROOM_DIR / "earthquake.compare.mujoco.json")
    base = {(e["objectId"], e["event"]) for e in doc["baseline"]["events"]}
    after = {(e["objectId"], e["event"]) for e in doc["withInterventions"]["events"]}
    assert ("obj_01", "tip") in base and not any(oid == "obj_01" for oid, _ in after)
    assert doc["baseline"] == load(ROOM_DIR / "earthquake.run.mujoco.json")


MAIN_EVENTS = {"tip", "fall", "path_obstructed"}


def main_hazards(doc):
    """What the demo shows, without cross-machine float noise (#105, leader decision):
    tip / fall / path_obstructed events, blocked routes and verifier statuses per run;
    run id, object ids and frame count for poses."""
    if "tracks" in doc:  # poses.v2
        return {
            "runId": doc["runId"],
            "objects": sorted(t["objectId"] for t in doc["tracks"]),
            "frameCount": doc["frameCount"],
        }
    runs = (
        {"baseline": doc["baseline"], "after": doc["withInterventions"]}
        if "baseline" in doc
        else {"run": doc}
    )
    return {
        name: {
            "runId": run["runId"],
            "events": sorted(
                (e["objectId"], e["event"], e.get("targetId") or "")
                for e in run["events"]
                if e["event"] in MAIN_EVENTS
            ),
            "blockedRoutes": sorted(run["summary"]["blockedRoutes"]),
            "verification": {v["objectId"]: v["status"] for v in run.get("verification") or []},
        }
        for name, run in runs.items()
    }


@pytest.mark.skipif(importlib.util.find_spec("mujoco") is None, reason="mujoco not installed")
def test_mujoco_fixtures_are_current(script, tmp_path_factory):
    """Regenerates every file (CoACD on 9 meshes, 180 s budget: ~25 s cold here) and
    compares the main hazards, not bytes: low-severity events and float details differ
    between machines (#105: Computer 1 vs Computer 3), and that is no regression.
    ``scripts/make_scanned_fixtures.py --check`` still does the byte comparison."""
    cache = tmp_path_factory.getbasetemp().parent / "safetwin-coacd-test"
    docs = script.generate(cache)
    for path, doc in docs.items():
        committed = json.loads(path.read_text(encoding="utf-8"))
        assert main_hazards(doc) == main_hazards(committed), path.name
