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
from app.contracts import CONTRACTS_DIR, fixture
from app.main import create_app
from tests.schema_check import _registry, assert_valid

API = "/api/v1"
MJ_RUN = fixture("scanned-room/earthquake.run.mujoco")
MJ_COMPARE = fixture("scanned-room/earthquake.compare.mujoco")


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
    run_id = MJ_RUN["runId"]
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


def test_scanned_room_serves_the_cached_mujoco_run_and_its_poses(settings: Settings) -> None:
    client = app_with(settings, "physics_mujoco")
    run = client.post(f"{API}/modules/earthquake/run", json=request_for(scanned_session(client)))
    run = run.json()
    assert_valid(run, "module-run-result")
    assert (run["runId"], run["engine"], run["source"]) == (
        MJ_RUN["runId"],
        "physics_mujoco",
        "cached_run",
    )
    url = run["playback"]["keyframesUrl"]
    poses = client.get(f"{API}/{url}").json()
    assert poses["runId"] == run["runId"]


def test_scanned_room_compare_is_cached_on_both_sides(settings: Settings) -> None:
    client = app_with(settings, "physics_mujoco")
    fix = [{"type": "anchor_assumed", "objectId": "obj_01"}]
    body = request_for(scanned_session(client), interventions=fix)
    result = client.post(f"{API}/modules/earthquake/compare", json=body).json()
    assert result["baseline"]["runId"] == MJ_COMPARE["baseline"]["runId"]
    assert result["withInterventions"]["runId"] == MJ_COMPARE["withInterventions"]["runId"]
    for side in ("baseline", "withInterventions"):
        url = result[side]["playback"]["keyframesUrl"]
        assert client.get(f"{API}/{url}").status_code == 200


def test_the_default_engine_serves_the_cached_shake_run(settings: Settings) -> None:
    client = app_with(settings, None)
    run = client.post(f"{API}/modules/earthquake/run", json=request_for(scanned_session(client)))
    run = run.json()
    shake = fixture("scanned-room/earthquake.compare.shake")["baseline"]
    assert (run["engine"], run["source"], run["runId"]) == (
        "physics_shake",
        "cached_run",
        shake["runId"],
    )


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
