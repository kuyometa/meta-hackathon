"""Serving physics_mujoco runs: poses route, meshes + hull cache, scanned-room cache (#89)."""

from __future__ import annotations

import copy
import json
import types

import pytest
from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator

from app import simulation
from app.config import Settings
from app.contracts import CONTRACTS_DIR, DEMO_ROOM, DEMO_ROOM_DIR, fixture
from app.main import create_app
from tests.schema_check import _registry, assert_valid

API = "/api/v1"
DEMO = DEMO_ROOM + "/earthquake.run{}.{}.{}"  # the demo room's runs per level (#154)
LEVELS = json.loads((DEMO_ROOM_DIR / "levels.json").read_text("utf-8"))["levels"]
TAGS = [lv["runs"]["baseline"]["run"].split(".")[2] for lv in LEVELS]  # mmi5 ... strong


def demo_request(session_id: str, name: str = "baseline", tag: str = "strong") -> dict:
    body = fixture(DEMO.format("-request", tag, name))
    body["sessionId"] = session_id
    return body


def assert_poses(payload: dict) -> None:
    schema = json.loads((CONTRACTS_DIR / "scene" / "poses.schema.json").read_text("utf-8"))
    problems = [
        e.message for e in Draft202012Validator(schema, registry=_registry()).iter_errors(payload)
    ]
    assert not problems, problems[:3]


def app_with(settings: Settings, engine: str | None) -> TestClient:
    return TestClient(create_app(settings.model_copy(update={"safetwin_engine": engine})))


def scanned_session(client: TestClient) -> str:
    response = client.post(f"{API}/rooms/analyze", files={"useDemo": (None, "true")})
    assert response.status_code == 200, response.text
    return response.json()["sessionId"]


def request_for(session_id: str, **extra) -> dict:
    body = fixture("earthquake.run-request")
    body["sessionId"] = session_id
    body.update(extra)
    return body


# --- poses route ------------------------------------------------------------------------------


def test_fixture_poses_are_served_by_run_id(client: TestClient) -> None:
    run_id = fixture("scanned-room/earthquake.run.mujoco")["runId"]
    response = client.get(f"{API}/runs/{run_id}.poses.json")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("application/json")
    poses = response.json()
    assert poses["runId"] == run_id
    assert_poses(poses)


@pytest.mark.parametrize("run_id", ["run_earthquake_nothing", "not-a-run", "run_" + "x" * 90])
def test_unknown_run_poses_are_a_404_envelope(client: TestClient, run_id: str) -> None:
    response = client.get(f"{API}/runs/{run_id}.poses.json")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"


# --- the scanned demo room's cached engine runs (#98) ------------------------------------------


def test_levels_json_lists_five_stops_in_order() -> None:
    assert [lv["words"] for lv in LEVELS] == [
        "Moderate", "Strong", "Very strong", "Severe", "Violent",
    ]  # fmt: skip
    assert TAGS == ["mmi5", "mmi6", "mmi7", "mmi8", "strong"]


@pytest.mark.parametrize("tag", TAGS)
@pytest.mark.parametrize("name", ["baseline", "anchor-bookshelf", "fixed"])
def test_every_level_of_the_demo_room_is_served_cached_with_poses(
    settings: Settings, tag: str, name: str
) -> None:
    client = app_with(settings, "physics_mujoco")
    body = demo_request(scanned_session(client), name, tag)
    run = client.post(f"{API}/modules/earthquake/run", json=body).json()
    assert_valid(run, "module-run-result")
    expected = fixture(DEMO.format("", tag, name))
    assert (run["runId"], run["source"]) == (expected["runId"], "cached_run")
    assert run["events"] == expected["events"]
    poses = client.get(f"{API}/{run['playback']['keyframesUrl']}")
    assert poses.status_code == 200 and poses.json()["runId"] == run["runId"]


def test_the_demo_room_serves_its_violent_baseline_cached_with_poses(settings: Settings) -> None:
    client = app_with(settings, "physics_mujoco")
    run = client.post(f"{API}/modules/earthquake/run", json=demo_request(scanned_session(client)))
    run = run.json()
    assert_valid(run, "module-run-result")
    expected = fixture(DEMO.format("", "strong", "baseline"))
    assert (run["runId"], run["engine"], run["source"]) == (
        expected["runId"],
        "physics_mujoco",
        "cached_run",
    )
    events = {(e["objectId"], e["event"], e.get("targetId")) for e in run["events"]}
    assert ("obj_01", "tip", None) in events
    assert any(e[1:] == ("path_obstructed", "door_01") for e in events)  # the desk (#152)
    assert run["summary"]["blockedRoutes"] == ["door_01"]
    poses = client.get(f"{API}/{run['playback']['keyframesUrl']}")
    assert poses.status_code == 200
    assert poses.json()["runId"] == run["runId"]
    assert_poses(poses.json())


@pytest.mark.parametrize("tag", TAGS)
@pytest.mark.parametrize("name", ["anchor-bookshelf", "fixed"])
def test_the_demo_room_compares_are_cached_on_both_sides(
    settings: Settings, tag: str, name: str
) -> None:
    client = app_with(settings, "physics_mujoco")
    body = demo_request(scanned_session(client), name, tag)
    result = client.post(f"{API}/modules/earthquake/compare", json=body).json()
    assert_valid(result, "comparison-result")
    expected = fixture(f"{DEMO_ROOM}/earthquake.compare.{tag}.{name}")
    for side in ("baseline", "withInterventions"):
        assert result[side]["runId"] == expected[side]["runId"]
        assert result[side]["source"] == "cached_run"
        url = result[side]["playback"]["keyframesUrl"]
        assert client.get(f"{API}/{url}").status_code == 200
    assert result["diff"] == expected["diff"]
    if tag == "strong":
        assert result["diff"]["blockedRoutesBefore"] == ["door_01"]
        assert result["diff"]["blockedRoutesAfter"] == []


def test_another_engine_setting_never_gets_the_mujoco_demo_runs(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    seen: dict = {}
    monkeypatch.setattr(simulation, "_sim", fake_mujoco_library(seen))
    client = app_with(settings, None)
    run = client.post(f"{API}/modules/earthquake/run", json=demo_request(scanned_session(client)))
    assert run.json()["source"] != "cached_run"
    assert "meshes" in seen  # the library ran: no cached MuJoCo result for this setting


def test_another_fix_on_the_demo_room_runs_the_engine(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    seen: dict = {}
    monkeypatch.setattr(simulation, "_sim", fake_mujoco_library(seen))
    client = app_with(settings, "physics_mujoco")
    body = demo_request(scanned_session(client))
    body["interventions"] = [{"type": "anchor_assumed", "objectId": "obj_05"}]
    run = client.post(f"{API}/modules/earthquake/run", json=body).json()
    assert run["source"] != "cached_run"
    assert seen["engine"] == "physics_mujoco"
    assert len(seen["meshes"]) == 9  # demo-v3's meshes


# --- live MuJoCo runs: meshes, hull cache, kept poses (fake library) -----------------------------


def fake_mujoco_library(seen: dict) -> types.SimpleNamespace:
    poses_by_run: dict[str, dict] = {}
    template = fixture("scanned-room/earthquake.run.mujoco")

    def run_module(module_id, twin, request, *, engine=None, meshes=None, cache_dir=None):
        seen.update(engine=engine, meshes=dict(meshes or {}), cache_dir=cache_dir)
        result = copy.deepcopy(template)
        result["runId"] = "run_earthquake_mj_fake0001"
        result["source"] = "engine"
        result["playback"]["keyframesUrl"] = "runs/run_earthquake_mj_fake0001.poses.json"
        poses_by_run[result["runId"]] = {"version": "poses.v2", "runId": result["runId"]}
        return result

    return types.SimpleNamespace(
        run_module=run_module,
        get_poses=lambda run_id: copy.deepcopy(poses_by_run.get(run_id)),
        load_module=lambda module_id: {"engine": "physics_shake"},
        UnsupportedEngineError=type("Unsupported", (ValueError,), {}),
        UnknownModuleError=LookupError,
    )


def test_mujoco_gets_meshes_and_a_hull_cache_and_keeps_poses(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    seen: dict = {}
    monkeypatch.setattr(simulation, "_sim", fake_mujoco_library(seen))
    client = app_with(settings, "physics_mujoco")
    session_id = scanned_session(client)
    # A request the cache does not hold, so the (fake) engine runs.
    body = request_for(session_id, profile={"children": True})
    run = client.post(f"{API}/modules/earthquake/run", json=body).json()
    assert run["source"] == "engine" and seen["engine"] == "physics_mujoco"
    twin = client.get(f"{API}/rooms/{session_id}").json()
    assert sorted(seen["meshes"]) == sorted(o["id"] for o in twin["objects"])
    assert all(p.is_file() for p in seen["meshes"].values())
    assert seen["cache_dir"] == settings.data_dir / "hulls"

    # After a restart (new app, same DATA_DIR, library cache gone) the poses still load.
    monkeypatch.setattr(simulation, "_sim", fake_mujoco_library({}))
    again = app_with(settings, "physics_mujoco")
    response = again.get(f"{API}/runs/run_earthquake_mj_fake0001.poses.json")
    assert response.status_code == 200 and response.json()["runId"] == "run_earthquake_mj_fake0001"


def test_shake_runs_get_no_mujoco_extras(settings: Settings, monkeypatch) -> None:
    seen: dict = {}
    monkeypatch.setattr(simulation, "_sim", fake_mujoco_library(seen))
    client = app_with(settings, "physics_shake")
    body = request_for(scanned_session(client), profile={"children": True})
    client.post(f"{API}/modules/earthquake/run", json=body)
    assert seen["engine"] == "physics_shake" and seen["meshes"] == {} and seen["cache_dir"] is None


def test_the_coacd_budget_reaches_a_library_that_accepts_it(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    seen: dict = {}
    lib = fake_mujoco_library(seen)
    inner = lib.run_module

    def run_module(module_id, twin, request, *, engine=None, meshes=None, cache_dir=None,
                   coacd_budget_s=None):  # fmt: skip
        seen["budget"] = coacd_budget_s
        return inner(module_id, twin, request, engine=engine, meshes=meshes, cache_dir=cache_dir)

    lib.run_module = run_module
    monkeypatch.setattr(simulation, "_sim", lib)
    client = TestClient(
        create_app(settings.model_copy(update={"safetwin_engine": "physics_mujoco",
                                               "coacd_budget_s": 180.0}))
    )  # fmt: skip
    body = request_for(scanned_session(client), profile={"children": True})
    client.post(f"{API}/modules/earthquake/run", json=body)
    assert seen["budget"] == 180.0


AGENT = json.loads((DEMO_ROOM_DIR / "agent" / "index.json").read_text("utf-8"))["recordings"]
TAG_OF = {lv["words"]: tag for lv, tag in zip(LEVELS, TAGS, strict=True)}


@pytest.mark.parametrize("entry", AGENT, ids=[f"{e['level']}-{e['run']}" for e in AGENT])
def test_recorded_glimmer_advice_is_served_for_its_demo_run(
    settings: Settings, entry: dict
) -> None:
    client = app_with(settings, "physics_mujoco")
    session = scanned_session(client)
    body = demo_request(session, entry["run"], TAG_OF[entry["level"]])
    run = client.post(f"{API}/modules/earthquake/run", json=body).json()
    assert run["runId"] == entry["runId"]
    ask = {"apiVersion": "v1", "sessionId": session, "moduleId": "earthquake",
           "runId": run["runId"], "profile": body.get("profile", {})}  # fmt: skip
    analysis = client.post(f"{API}/agent/analyze", json=ask).json()
    assert_valid(analysis, "safety-analysis")
    assert (analysis["source"], analysis["modelRun"]["status"]) == ("muse_glimmer", "cached")
    texts = [analysis["headline"], *(o["text"] for o in analysis["observations"])]
    texts += [r[k] for r in analysis["recommendations"] for k in ("title", "why", "uncertainty")]
    assert not any("obj_" in t or "door_" in t for t in texts)  # names, not ids (#160)
