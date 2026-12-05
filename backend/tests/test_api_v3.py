"""API additions for spec v3 (#57): attribute estimates, confirmed twin, room assets."""

from __future__ import annotations

import copy

from fastapi.testclient import TestClient

from app.config import Settings
from app.contracts import DEMO_SESSION_ID, fixture
from app.main import create_app
from tests.schema_check import assert_valid

API = "/api/v1"
PNG = b"\x89PNG\r\n\x1a\n" + b"room photo bytes"


class FakeGlimmer:
    """Answers for every object it is asked about (ids are read from the prompt)."""

    def __init__(self, fail: bool = False) -> None:
        self.fail = fail
        self.images: list[str | None] = []

    def complete(self, prompt: str, *, image: str | None, timeout_s: float) -> dict:
        self.images.append(image)
        if self.fail:
            raise TimeoutError("slow")
        ids = sorted({o["id"] for o in fixture("room-analysis.demo")["objects"]})
        return {
            "objects": [
                {
                    "id": i,
                    "type": "furniture",
                    "dimensionsM": {"width": 1.0, "height": 1.0, "depth": 0.5},
                    "confidence": 0.6,
                    "material": "wood",
                    "massKg": 20,
                    "massUncertainty": 0.3,
                    "contents": "unknown",
                    "anchored": "unknown",
                }
                for i in ids
            ]
        }


def analyze(client: TestClient, photo: bytes | None = PNG) -> dict:
    files = {"image": ("room.png", photo, "image/png")} if photo else None
    data = None if photo else {"useDemo": "true"}
    response = client.post(f"{API}/rooms/analyze", files=files, data=data)
    assert response.status_code == 200, response.text
    body = response.json()
    assert_valid(body, "room-analysis")
    return body


# --- /rooms/analyze -----------------------------------------------------------------------


def test_analyze_reports_both_model_runs_and_estimates(client: TestClient) -> None:
    body = analyze(client)
    assert body["modelRun"]["provider"] == "fixture"
    assert [r["provider"] for r in body["modelRuns"]] == ["fixture", "glimmer-attributes"]
    assert body["modelRuns"][1]["status"] == "mock"  # no Glimmer adapter configured
    for obj in body["objects"]:
        assert_valid(obj, "object")
        assert obj["attributes"]["estimateSource"] == "fallback"
        assert obj["physics"]["massKg"] > 0 and obj["physics"]["massUncertainty"] >= 0


def test_analyze_keeps_the_demo_sizes(client: TestClient) -> None:
    demo = {o["id"]: o for o in fixture("room-analysis.demo")["objects"]}
    for obj in analyze(client)["objects"]:
        assert obj["dimensionsM"] == demo[obj["id"]]["dimensionsM"]


def test_analyze_uses_glimmer_when_configured(settings: Settings) -> None:
    model = FakeGlimmer()
    client = TestClient(create_app(settings, attribute_model=model))
    body = analyze(client)
    assert body["modelRuns"][1]["status"] == "ok"
    assert {o["attributes"]["estimateSource"] for o in body["objects"]} == {"glimmer"}
    assert model.images[0].startswith("data:image/png;base64,")
    assert client.app.state.store.get(body["sessionId"]).photo is not None  # for /reconstruct


def test_analyze_degrades_when_glimmer_fails(settings: Settings) -> None:
    client = TestClient(create_app(settings, attribute_model=FakeGlimmer(fail=True)))
    body = analyze(client)
    assert body["modelRuns"][1]["status"] == "degraded"
    assert {o["attributes"]["estimateSource"] for o in body["objects"]} == {"fallback"}
    assert any("Glimmer estimates were unavailable" in w for w in body["warnings"])


# --- PUT /rooms/{id} ----------------------------------------------------------------------


def confirmed_twin(session_id: str = DEMO_SESSION_ID) -> dict:
    twin = fixture("demo-room")
    twin["sessionId"] = session_id
    obj = twin["objects"][0]
    obj["dimensionsM"] = {"width": 0.7, "height": 1.8, "depth": 0.28, "source": "user_confirmed"}
    obj["physics"].update(
        massKg=40, massSource="user_confirmed", contents="books, top shelves full", anchored="no"
    )
    return twin


def test_put_keeps_user_confirmed_values_through_analyze(client: TestClient) -> None:
    twin = confirmed_twin()
    assert_valid(twin, "room-session")
    response = client.put(f"{API}/rooms/{DEMO_SESSION_ID}", json=twin)
    assert response.status_code == 200, response.text
    assert response.json() == twin

    # A new analysis of the same session never touches the saved twin.
    client.post(
        f"{API}/rooms/analyze",
        files={"image": ("room.png", PNG, "image/png")},
        data={"sessionId": DEMO_SESSION_ID},
    )
    saved = client.get(f"{API}/rooms/{DEMO_SESSION_ID}").json()
    assert saved == twin


# --- GET /rooms/{id}/assets ---------------------------------------------------------------


def test_assets_for_the_demo_room(client: TestClient) -> None:
    response = client.get(f"{API}/rooms/{DEMO_SESSION_ID}/assets")
    assert response.status_code == 200, response.text
    body = response.json()
    assert_valid(body, "room-assets")
    twin = fixture("demo-room")
    assert body["source"] == twin["provenance"]["pipelineSource"]
    assert [o["objectId"] for o in body["objects"]] == [o["id"] for o in twin["objects"]]
    assert body["openings"] == twin["openings"]


def test_assets_follow_the_confirmed_twin(client: TestClient) -> None:
    twin = confirmed_twin()
    twin["objects"][0]["asset"] = {"kind": "sam3d", "url": "/api/v1/assets/" + "a" * 64}
    del twin["objects"][1]["asset"]
    client.put(f"{API}/rooms/{DEMO_SESSION_ID}", json=twin)
    body = client.get(f"{API}/rooms/{DEMO_SESSION_ID}/assets").json()
    assert_valid(body, "room-assets")
    first, second = body["objects"][0], body["objects"][1]
    assert first["asset"]["kind"] == "sam3d" and first["dimensionsM"]["width"] == 0.7
    assert second["asset"] == {"kind": "primitive", "url": None}


def test_assets_unknown_session_is_404(client: TestClient) -> None:
    response = client.get(f"{API}/rooms/sess_nope/assets")
    assert response.status_code == 404
    assert_valid(response.json(), "error")


def test_assets_input_twin_is_not_mutated(client: TestClient) -> None:
    before = copy.deepcopy(client.app.state.store.twin(DEMO_SESSION_ID))
    client.get(f"{API}/rooms/{DEMO_SESSION_ID}/assets")
    assert client.app.state.store.twin(DEMO_SESSION_ID) == before


# --- rule fallback on a physics_mujoco run (#62) ------------------------------------------


def test_rule_fallback_copies_verification_and_never_upgrades_it() -> None:
    from app.agent import rules

    run = fixture("earthquake.run.mujoco")
    analysis = rules.analyze(fixture("demo-room"), run)
    assert_valid(analysis, "safety-analysis")
    status = {v["objectId"]: v["status"] for v in run["verification"]}
    for obs in analysis["observations"]:
        assert obs.get("verification") == status.get(obs["objectId"])
        if obs.get("verification") == "uncertain":
            assert obs["confidence"] == "low" and "uncertain" in obs["text"]
            assert ".." not in obs["text"]
    texts = " ".join(o["text"] for o in analysis["observations"])
    assert " hit the " in texts  # collide


def test_rule_fallback_without_verification_is_unchanged() -> None:
    from app.agent import rules

    analysis = rules.analyze(fixture("demo-room"), fixture("earthquake.run"))
    assert all("verification" not in o for o in analysis["observations"])
    assert {o["confidence"] for o in analysis["observations"]} == {"medium"}


# --- run cache and compare ----------------------------------------------------------------

ANCHOR = [{"type": "anchor_assumed", "objectId": "obj_01"}]


def run_body(**extra) -> dict:
    body = fixture("earthquake.run-request")
    body["sessionId"] = DEMO_SESSION_ID
    body.update(extra)
    return body


def test_compare_anchor_on_the_demo_room_matches_the_fixture(client: TestClient) -> None:
    response = client.post(f"{API}/modules/earthquake/compare", json=run_body(interventions=ANCHOR))
    assert response.status_code == 200, response.text
    result = response.json()
    assert_valid(result, "comparison-result")
    expected = fixture("earthquake.compare")
    assert result["diff"]["blockedRoutesBefore"] == ["door_01"]
    assert result["diff"]["blockedRoutesAfter"] == []
    assert [(e["objectId"], e["event"]) for e in result["diff"]["removedEvents"]] == [
        (e["objectId"], e["event"]) for e in expected["diff"]["removedEvents"]
    ]
    assert result["assumptions"] == expected["assumptions"]
    assert (
        result["baseline"]["interventions"] == []
        and result["withInterventions"]["interventions"] == ANCHOR
    )
    assert result["baseline"]["scenario"] == result["withInterventions"]["scenario"]

    # Both runs are stored, so the agent can analyse the "after" run.
    for run in (result["baseline"], result["withInterventions"]):
        assert client.app.state.store.run(DEMO_SESSION_ID, run["runId"]) is not None


def test_compare_reuses_a_cached_baseline(client: TestClient) -> None:
    client.post(f"{API}/modules/earthquake/run", json=run_body())
    result = client.post(
        f"{API}/modules/earthquake/compare", json=run_body(interventions=ANCHOR)
    ).json()
    assert result["baseline"]["source"] == "cached_run"
    assert result["withInterventions"]["source"] == "engine"


def test_compare_needs_an_intervention(client: TestClient) -> None:
    response = client.post(f"{API}/modules/earthquake/compare", json=run_body())
    assert response.status_code == 422
    assert_valid(response.json(), "error")


def test_compare_unknown_session_is_404(client: TestClient) -> None:
    body = run_body(interventions=ANCHOR)
    body["sessionId"] = "sess_nope"
    assert client.post(f"{API}/modules/earthquake/compare", json=body).status_code == 404


def test_compare_without_simulation_serves_the_demo_comparison(client: TestClient, monkeypatch):
    from app import simulation

    monkeypatch.setattr(simulation, "_sim", None)
    response = client.post(f"{API}/modules/earthquake/compare", json=run_body(interventions=ANCHOR))
    assert response.status_code == 200
    assert response.json() == fixture("earthquake.compare")


def test_cache_key_ignores_session_but_not_the_room() -> None:
    from app.runs import RunCache

    twin, request = fixture("demo-room"), run_body()
    other = {**request, "sessionId": "sess_other"}
    assert RunCache.key("earthquake", twin, request) == RunCache.key("earthquake", twin, other)
    moved = copy.deepcopy(twin)
    moved["objects"][0]["transform"]["position"][0] += 0.1
    assert RunCache.key("earthquake", twin, request) != RunCache.key("earthquake", moved, request)


def test_diff_lists_verification_changes_on_mujoco_runs() -> None:
    from app.runs import diff

    compare = fixture("earthquake.compare.mujoco")
    result = diff(compare["baseline"], compare["withInterventions"])
    assert result["verificationChanges"] == compare["diff"]["verificationChanges"]
    assert {(e["objectId"], e["event"]) for e in result["removedEvents"]} == {
        (e["objectId"], e["event"]) for e in compare["diff"]["removedEvents"]
    }
