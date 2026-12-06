"""Child Safety (beta, #167): the demo room's static_rules runs and their rule advice."""

from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.contracts import DEMO_ROOM, fixture
from app.main import create_app
from tests.schema_check import assert_valid

API = "/api/v1"
NAMES = ("baseline", "fixed")


def client_for(settings: Settings, engine: str | None = "physics_mujoco") -> TestClient:
    return TestClient(create_app(settings.model_copy(update={"safetwin_engine": engine})))


def session(client: TestClient) -> str:
    return client.post(f"{API}/rooms/analyze", files={"useDemo": (None, "true")}).json()[
        "sessionId"
    ]


def request(sid: str, name: str) -> dict:
    body = fixture(f"{DEMO_ROOM}/child_safety.run-request.{name}")
    return {**body, "sessionId": sid}


def analyze(client: TestClient, sid: str, run: dict) -> dict:
    ask = {"apiVersion": "v1", "sessionId": sid, "moduleId": "child_safety",
           "runId": run["runId"], "profile": {"childAgeYears": 3}}  # fmt: skip
    return client.post(f"{API}/agent/analyze", json=ask).json()


@pytest.mark.parametrize("name", NAMES)
def test_the_fixtures_match_the_schemas(name: str) -> None:
    assert_valid(fixture(f"{DEMO_ROOM}/child_safety.run-request.{name}"), "module-run-request")
    assert_valid(fixture(f"{DEMO_ROOM}/child_safety.run.{name}"), "module-run-result")


def test_child_safety_is_listed_and_runnable(settings: Settings) -> None:
    modules = client_for(settings).get(f"{API}/modules").json()
    assert_valid(modules, "module-list")
    status = {m["id"]: m["status"] for m in modules["modules"]}
    expected = {m["id"]: m["status"] for m in fixture("modules")["modules"]}
    assert status["child_safety"] == expected["child_safety"]
    assert status["child_safety"] in ("beta", "available")
    assert status["earthquake"] == "available"


@pytest.mark.parametrize("engine", ["physics_mujoco", "physics_shake", None])
@pytest.mark.parametrize("name", NAMES)
def test_the_demo_runs_are_served_cached_on_any_engine_switch(
    settings: Settings, name: str, engine: str | None
) -> None:
    client = client_for(settings, engine)
    sid = session(client)
    run = client.post(f"{API}/modules/child_safety/run", json=request(sid, name)).json()
    assert_valid(run, "module-run-result")
    expected = fixture(f"{DEMO_ROOM}/child_safety.run.{name}")
    assert (run["runId"], run["source"]) == (expected["runId"], "cached_run")
    assert run["findings"] == expected["findings"]


def test_compare_baseline_and_fixed(settings: Settings) -> None:
    client = client_for(settings)
    sid = session(client)
    result = client.post(f"{API}/modules/child_safety/compare", json=request(sid, "fixed"))
    result = result.json()
    assert_valid(result, "comparison-result")
    assert result["baseline"]["source"] == result["withInterventions"]["source"] == "cached_run"
    removed = {(f["objectId"], f["rule"]) for f in result["diff"]["removedFindings"]}
    assert removed == {
        ("obj_01", "tall_furniture_unanchored"), ("obj_10", "object_on_tall_furniture"),
        ("obj_04", "climbable_near_window"), ("obj_05", "climbable_near_window"),
    }  # fmt: skip
    assert result["diff"]["addedFindings"] == []


def _texts(analysis: dict) -> list[str]:
    texts = [analysis["headline"], analysis["disclaimer"]]
    texts += [o["text"] for o in analysis["observations"]]
    texts += [r[k] for r in analysis["recommendations"] for k in ("title", "why", "uncertainty")]
    return texts


def test_the_baseline_gets_the_rule_advice(settings: Settings) -> None:
    # Glimmer configured and live: Child Safety still gets the rule fallback (no Glimmer).
    live = settings.model_copy(update={"glimmer_base_url": "http://127.0.0.1:9/v1",
                                       "glimmer_model": "m", "glimmer_live": True})  # fmt: skip
    client = client_for(live)
    sid = session(client)
    run = client.post(f"{API}/modules/child_safety/run", json=request(sid, "baseline")).json()
    analysis = analyze(client, sid, run)
    assert_valid(analysis, "safety-analysis")
    assert analysis["source"] == "rule_fallback"
    assert analysis["modelRun"]["provider"] == "rule-fallback"
    recs = [
        (r["actionType"], r["targetObjectId"], r["priority"]) for r in analysis["recommendations"]
    ]
    assert recs == [("anchor", "obj_01", "high"), ("move_object", "obj_10", "medium"),
                    ("move_object", "obj_04", "medium")]  # fmt: skip
    titles = [r["title"] for r in analysis["recommendations"]]
    assert titles[0] == "Consider anchoring the bookshelf to the wall"
    assert "skateboard" in titles[1]
    assert "wooden chair" in titles[2] and "armchair" in titles[2] and "window" in titles[2]
    assert analysis["headline"] == "Anchor the bookshelf to the wall"
    # Cites the CPSC Anchor It! source (sources.json), not the earthquake guide.
    assert {ref for r in analysis["recommendations"] for ref in r["sourceRefs"]} == {
        "src_cpsc_anchor_it"
    }
    assert [s["id"] for s in analysis["sources"]] == ["src_cpsc_anchor_it"]
    assert len(analysis["observations"]) == 4
    assert all(o["basis"] == "rule_finding" for o in analysis["observations"])
    for text in _texts(analysis):
        assert "obj_" not in text and "\u2014" not in text, text
        assert "in this scenario" not in text.lower()  # nothing was simulated


def test_the_fixed_run_says_there_is_nothing_left(settings: Settings) -> None:
    client = client_for(settings)
    sid = session(client)
    run = client.post(f"{API}/modules/child_safety/run", json=request(sid, "fixed")).json()
    analysis = analyze(client, sid, run)
    assert_valid(analysis, "safety-analysis")
    assert analysis["recommendations"] == [] and analysis["observations"] == []
    assert analysis["headline"] == "No child safety findings in this room check"


def test_earthquake_advice_is_unchanged(settings: Settings) -> None:
    client = client_for(settings)
    sid = session(client)
    body = {**fixture(f"{DEMO_ROOM}/earthquake.run-request.mmi6.baseline"), "sessionId": sid}
    run = client.post(f"{API}/modules/earthquake/run", json=body).json()
    assert run["source"] == "cached_run" and run["engine"] == "physics_mujoco"
    ask = {"apiVersion": "v1", "sessionId": sid, "moduleId": "earthquake",
           "runId": run["runId"], "profile": body.get("profile", {})}  # fmt: skip
    analysis = client.post(f"{API}/agent/analyze", json=ask).json()
    assert analysis["source"] == "rule_fallback"
    assert json.dumps(analysis).count("rule_finding") == 0
    assert {s["id"] for s in analysis["sources"]} <= {"src_afad_home_preparedness"}
