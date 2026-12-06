"""Accessibility (beta, #177): the demo room's reach_and_path runs and their rule advice."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.agent.rules import source_library
from app.config import Settings
from app.contracts import DEMO_ROOM, fixture
from app.main import create_app
from tests.schema_check import assert_valid

API = "/api/v1"
NAMES = ("baseline", "fixed")


def client_for(settings: Settings, engine: str | None = "physics_mujoco") -> TestClient:
    return TestClient(create_app(settings.model_copy(update={"safetwin_engine": engine})))


def session(client: TestClient) -> str:
    response = client.post(f"{API}/rooms/analyze", files={"useDemo": (None, "true")})
    return response.json()["sessionId"]


def request(sid: str, name: str) -> dict:
    return {**fixture(f"{DEMO_ROOM}/accessibility.run-request.{name}"), "sessionId": sid}


def run_and_analyze(client: TestClient, name: str) -> tuple[dict, dict]:
    sid = session(client)
    run = client.post(f"{API}/modules/accessibility/run", json=request(sid, name)).json()
    ask = {"apiVersion": "v1", "sessionId": sid, "moduleId": "accessibility",
           "runId": run["runId"], "profile": {}}  # fmt: skip
    return run, client.post(f"{API}/agent/analyze", json=ask).json()


def texts(analysis: dict) -> list[str]:
    out = [analysis["headline"], analysis["disclaimer"]]
    out += [o["text"] for o in analysis["observations"]]
    out += [r[k] for r in analysis["recommendations"] for k in ("title", "why", "uncertainty")]
    return out


@pytest.mark.parametrize("name", NAMES)
def test_the_fixtures_match_the_schemas(name: str) -> None:
    assert_valid(fixture(f"{DEMO_ROOM}/accessibility.run-request.{name}"), "module-run-request")
    assert_valid(fixture(f"{DEMO_ROOM}/accessibility.run.{name}"), "module-run-result")


def test_the_access_board_source_is_in_the_library() -> None:
    source = source_library()["src_access_board_ada"]
    assert source["url"] == "https://www.access-board.gov/ada/"
    assert source["publisher"] == "U.S. Access Board"


def test_accessibility_is_listed_and_runnable(settings: Settings) -> None:
    modules = client_for(settings).get(f"{API}/modules").json()
    assert_valid(modules, "module-list")
    status = {m["id"]: m["status"] for m in modules["modules"]}
    # Runnable whether the contract says beta or available (#179 made both available).
    expected = {m["id"]: m["status"] for m in fixture("modules")["modules"]}
    for module_id in ("accessibility", "child_safety"):
        assert status[module_id] == expected[module_id]
        assert status[module_id] in ("beta", "available")
    assert status["earthquake"] == "available"


@pytest.mark.parametrize("engine", ["physics_mujoco", "physics_shake", None])
@pytest.mark.parametrize("name", NAMES)
def test_the_demo_runs_are_served_cached(settings: Settings, name: str, engine: str | None) -> None:
    run, _ = run_and_analyze(client_for(settings, engine), name)
    assert_valid(run, "module-run-result")
    expected = fixture(f"{DEMO_ROOM}/accessibility.run.{name}")
    assert (run["runId"], run["source"]) == (expected["runId"], "cached_run")
    assert run["findings"] == expected["findings"]
    assert run.get("routes") == expected.get("routes")  # wheelchair routes, if any (#179)


def test_compare_baseline_and_fixed(settings: Settings) -> None:
    client = client_for(settings)
    sid = session(client)
    result = client.post(f"{API}/modules/accessibility/compare", json=request(sid, "fixed"))
    result = result.json()
    assert_valid(result, "comparison-result")
    assert result["baseline"]["source"] == result["withInterventions"]["source"] == "cached_run"
    removed = {(f["objectId"], f["rule"]) for f in result["diff"]["removedFindings"]}
    assert removed == {("obj_03", "door_approach_space"), ("obj_06", "target_approach_blocked")}
    assert result["diff"]["addedFindings"] == []


def test_the_baseline_gets_the_rule_advice(settings: Settings) -> None:
    live = settings.model_copy(update={"glimmer_base_url": "http://127.0.0.1:9/v1",
                                       "glimmer_model": "m", "glimmer_live": True})  # fmt: skip
    _, analysis = run_and_analyze(client_for(live), "baseline")
    assert_valid(analysis, "safety-analysis")
    assert analysis["source"] == "rule_fallback"
    recs = [(r["targetObjectId"], r["priority"]) for r in analysis["recommendations"]]
    assert recs == [("obj_03", "medium"), ("obj_06", "medium"), ("obj_01", "low")]
    titles = [r["title"] for r in analysis["recommendations"]]
    assert titles == [
        "Make room in front of the door: move the desk back",
        "Move the office chair so a wheelchair can pull up to the desk",
        "Keep things you use daily on shelves below about 1.2 m",
    ]
    assert [s["id"] for s in analysis["sources"]] == ["src_access_board_ada"]
    for text in texts(analysis):
        assert "obj_" not in text and "\u2014" not in text and "\u2013" not in text, text
        assert "in this scenario" not in text.lower()


def test_the_fixed_run_keeps_only_the_shelf_advice(settings: Settings) -> None:
    _, analysis = run_and_analyze(client_for(settings), "fixed")
    assert_valid(analysis, "safety-analysis")
    assert [r["targetObjectId"] for r in analysis["recommendations"]] == ["obj_01"]
    assert analysis["headline"] == "Keep things you use daily on shelves below about 1.2 m"
