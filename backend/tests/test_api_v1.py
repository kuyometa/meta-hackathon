"""API v1 endpoints in fixture mode (#15): responses validate against the contracts."""

from __future__ import annotations

import copy

import pytest
from fastapi.testclient import TestClient

from app import simulation
from app.contracts import DEMO_SESSION_ID, fixture
from tests.schema_check import assert_valid, errors

API = "/api/v1"


def run_request(session_id: str = DEMO_SESSION_ID, **extra) -> dict:
    body = fixture("earthquake.run-request")
    body["sessionId"] = session_id
    body.update(extra)
    return body


def assert_error(response, status: int, code: str) -> None:
    assert response.status_code == status, response.text
    assert_valid(response.json(), "error")
    assert response.json()["error"]["code"] == code


# --- self-check of the validator --------------------------------------------------------


def test_contract_fixtures_validate_and_broken_copy_is_rejected() -> None:
    assert_valid(fixture("earthquake.analysis"), "safety-analysis")
    broken = fixture("earthquake.analysis")
    broken["source"] = "live"
    assert errors(broken, "safety-analysis")


# --- modules ----------------------------------------------------------------------------


def test_list_modules(client: TestClient) -> None:
    response = client.get(f"{API}/modules")
    assert response.status_code == 200
    assert_valid(response.json(), "module-list")
    assert response.json() == fixture("modules")


# --- rooms ------------------------------------------------------------------------------


def test_analyze_room_returns_demo_room_in_a_new_session(client: TestClient) -> None:
    response = client.post(
        f"{API}/rooms/analyze",
        files={"image": ("room.jpg", b"\xff\xd8\xff fake jpeg", "image/jpeg")},
        data={"useDemo": "true"},
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert_valid(body, "room-analysis")
    assert body["source"] == "demo"
    assert body["modelRun"]["status"] == "mock"
    assert body["sessionId"] != DEMO_SESSION_ID

    twin = client.get(f"{API}/rooms/{body['sessionId']}")
    assert twin.status_code == 200
    assert_valid(twin.json(), "room-session")


def test_analyze_room_rejects_non_multipart(client: TestClient) -> None:
    response = client.post(f"{API}/rooms/analyze", json={"useDemo": True})
    assert_error(response, 415, "UNSUPPORTED_MEDIA_TYPE")


def test_analyze_room_rejects_uploads_over_10_mb(client: TestClient) -> None:
    big = b"0" * (10 * 1024 * 1024 + 1)
    response = client.post(f"{API}/rooms/analyze", files={"image": ("room.jpg", big, "image/jpeg")})
    assert_error(response, 413, "PAYLOAD_TOO_LARGE")


def test_put_then_get_twin_round_trips(client: TestClient) -> None:
    twin = fixture("demo-room")
    twin["sessionId"] = "sess_user_01"
    twin["objects"][0]["physics"]["anchored"] = "yes"
    response = client.put(f"{API}/rooms/sess_user_01", json=twin)
    assert response.status_code == 200, response.text
    assert_valid(response.json(), "room-session")
    assert client.get(f"{API}/rooms/sess_user_01").json() == twin


def test_put_twin_rejects_mismatched_session_id(client: TestClient) -> None:
    response = client.put(f"{API}/rooms/sess_other", json=fixture("demo-room"))
    assert_error(response, 422, "UNPROCESSABLE")


def test_put_twin_rejects_duplicate_object_ids(client: TestClient) -> None:
    twin = fixture("demo-room")
    twin["objects"].append(copy.deepcopy(twin["objects"][0]))
    response = client.put(f"{API}/rooms/{DEMO_SESSION_ID}", json=twin)
    assert_error(response, 422, "UNPROCESSABLE")


def test_put_twin_rejects_invalid_body(client: TestClient) -> None:
    twin = fixture("demo-room")
    del twin["provenance"]
    response = client.put(f"{API}/rooms/{DEMO_SESSION_ID}", json=twin)
    assert_error(response, 400, "INVALID_INPUT")


def test_get_unknown_session_is_404(client: TestClient) -> None:
    assert_error(client.get(f"{API}/rooms/sess_nope"), 404, "NOT_FOUND")


# --- module runs ------------------------------------------------------------------------


def test_run_earthquake_on_demo_room_matches_the_fixture_events(client: TestClient) -> None:
    response = client.post(f"{API}/modules/earthquake/run", json=run_request())
    assert response.status_code == 200, response.text
    result = response.json()
    assert_valid(result, "module-run-result")
    expected = fixture("earthquake.run")
    assert result["events"] == expected["events"]
    assert result["summary"]["blockedRoutes"] == ["door_01"]


def test_run_is_deterministic(client: TestClient) -> None:
    first = client.post(f"{API}/modules/earthquake/run", json=run_request()).json()
    second = client.post(f"{API}/modules/earthquake/run", json=run_request()).json()
    # The repeat is served from the run cache and labelled as such (#57).
    assert first["source"] == "engine" and second["source"] == "cached_run"
    assert {**first, "source": None} == {**second, "source": None}


def test_run_with_anchor_clears_the_exit(client: TestClient) -> None:
    body = run_request(interventions=[{"type": "anchor_assumed", "objectId": "obj_01"}])
    response = client.post(f"{API}/modules/earthquake/run", json=body)
    assert response.status_code == 200, response.text
    assert_valid(response.json(), "module-run-result")
    assert response.json()["summary"]["blockedRoutes"] == []


def test_run_preset_scenario_without_ground_motion(client: TestClient) -> None:
    body = run_request(scenario={"id": "shake_training_medium_v1", "label": "M", "durationSec": 5})
    response = client.post(f"{API}/modules/earthquake/run", json=body)
    assert response.status_code == 200, response.text


def test_run_unknown_module_is_404(client: TestClient) -> None:
    assert_error(client.post(f"{API}/modules/volcano/run", json=run_request()), 404, "NOT_FOUND")


def test_run_coming_soon_module_is_422(client: TestClient) -> None:
    response = client.post(f"{API}/modules/fire/run", json=run_request())
    assert_error(response, 422, "UNPROCESSABLE")


def test_run_unknown_session_is_404(client: TestClient) -> None:
    response = client.post(f"{API}/modules/earthquake/run", json=run_request("sess_nope"))
    assert_error(response, 404, "NOT_FOUND")


def test_run_disallowed_intervention_is_422(client: TestClient) -> None:
    body = run_request(interventions=[{"type": "cover_socket", "objectId": "obj_07"}])
    response = client.post(f"{API}/modules/earthquake/run", json=body)
    assert_error(response, 422, "UNPROCESSABLE")


def test_run_without_simulation_library_serves_demo_baseline(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(simulation, "_sim", None)
    response = client.post(f"{API}/modules/earthquake/run", json=run_request())
    assert response.status_code == 200
    assert response.json() == fixture("earthquake.run")

    body = run_request(interventions=[{"type": "anchor_assumed", "objectId": "obj_01"}])
    response = client.post(f"{API}/modules/earthquake/run", json=body)
    assert_error(response, 422, "UNPROCESSABLE")
    assert response.json()["error"]["fallbackAvailable"] is True


# --- agent ------------------------------------------------------------------------------


def analyze_request(run_id: str, module_id: str = "earthquake") -> dict:
    return {
        "apiVersion": "v1",
        "sessionId": DEMO_SESSION_ID,
        "moduleId": module_id,
        "runId": run_id,
        "profile": {},
    }


def test_agent_rule_fallback_for_an_engine_run(client: TestClient) -> None:
    run = client.post(f"{API}/modules/earthquake/run", json=run_request()).json()
    response = client.post(f"{API}/agent/analyze", json=analyze_request(run["runId"]))
    assert response.status_code == 200, response.text
    analysis = response.json()
    assert_valid(analysis, "safety-analysis")
    assert analysis["source"] == "rule_fallback"
    assert analysis["runId"] == run["runId"]
    # Bookshelf (tip + blocked door, high) first, then the TV (fell, medium).
    targets = [r["targetObjectId"] for r in analysis["recommendations"]]
    assert targets == ["obj_01", "obj_03"]
    assert analysis["recommendations"][0]["priority"] == "high"
    assert "door" in analysis["recommendations"][0]["why"]
    # Only ids from the verified source library, each resolved in `sources`.
    refs = {ref for r in analysis["recommendations"] for ref in r["sourceRefs"]}
    assert refs == {s["id"] for s in analysis["sources"]}


def test_agent_rule_fallback_after_anchoring(client: TestClient) -> None:
    body = run_request(interventions=[{"type": "anchor_assumed", "objectId": "obj_01"}])
    run = client.post(f"{API}/modules/earthquake/run", json=body).json()
    analysis = client.post(f"{API}/agent/analyze", json=analyze_request(run["runId"])).json()
    assert_valid(analysis, "safety-analysis")
    assert "obj_01" not in [r["targetObjectId"] for r in analysis["recommendations"]]


def test_agent_demo_fixture_for_the_demo_run(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(simulation, "_sim", None)
    run = client.post(f"{API}/modules/earthquake/run", json=run_request()).json()
    response = client.post(f"{API}/agent/analyze", json=analyze_request(run["runId"]))
    assert response.json() == fixture("earthquake.analysis")


def test_agent_unknown_run_is_404(client: TestClient) -> None:
    response = client.post(f"{API}/agent/analyze", json=analyze_request("run_nope"))
    assert_error(response, 404, "NOT_FOUND")


def test_agent_module_mismatch_is_422(client: TestClient) -> None:
    run = client.post(f"{API}/modules/earthquake/run", json=run_request()).json()
    response = client.post(f"{API}/agent/analyze", json=analyze_request(run["runId"], "fire"))
    assert_error(response, 422, "UNPROCESSABLE")


def test_agent_invalid_body_is_400(client: TestClient) -> None:
    response = client.post(f"{API}/agent/analyze", json={"apiVersion": "v1"})
    assert_error(response, 400, "INVALID_INPUT")
