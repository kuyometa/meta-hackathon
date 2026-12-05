"""'Use the demo room' serves the scanned bedroom with its real meshes (#80, ADR-0005)."""

from __future__ import annotations

from fastapi.testclient import TestClient

from app import contracts, simulation
from tests.schema_check import assert_valid

API = "/api/v1"


def use_demo(client: TestClient) -> dict:
    response = client.post(f"{API}/rooms/analyze", files={"useDemo": (None, "true")})
    assert response.status_code == 200, response.text
    return response.json()


def test_use_demo_gives_the_scanned_room(client: TestClient) -> None:
    analysis = use_demo(client)
    assert_valid(analysis, "room-analysis")
    assert analysis["source"] == "demo"
    assert [o["label"] for o in analysis["objects"]][:3] == ["bookshelf", "bed", "desk"]

    twin = client.get(f"{API}/rooms/{analysis['sessionId']}").json()
    assert_valid(twin, "room-session")
    assert twin["provenance"]["pipelineSource"] == "demo"
    assert [o["id"] for o in twin["openings"]] == ["door_01"]
    assert len(twin["objects"]) == 9


def test_the_scanned_meshes_are_served(client: TestClient) -> None:
    twin = client.get(f"{API}/rooms/{use_demo(client)['sessionId']}").json()
    urls = [o["asset"]["url"] for o in twin["objects"]]
    assert all(o["asset"]["kind"] == "sam3d" for o in twin["objects"])
    for url in urls:
        response = client.get(url)
        assert response.status_code == 200 and response.content[:4] == b"glTF"


def test_a_missing_mesh_becomes_a_box(client: TestClient, monkeypatch, settings) -> None:
    from app.main import create_app

    monkeypatch.setattr(contracts, "SCANNED_GLB_DIR", settings.data_dir / "nowhere")
    fresh = TestClient(
        create_app(settings.model_copy(update={"data_dir": settings.data_dir / "b"}))
    )
    twin = fresh.get(f"{API}/rooms/{use_demo(fresh)['sessionId']}").json()
    assert_valid(twin, "room-session")
    assert {o["asset"]["kind"] for o in twin["objects"]} == {"primitive"}


def test_the_demo_story_runs_on_the_scanned_room(client: TestClient) -> None:
    if simulation._sim is None:  # pragma: no cover - the library is installed in CI
        return
    session_id = use_demo(client)["sessionId"]
    body = contracts.fixture("earthquake.run-request")
    body["sessionId"] = session_id
    run = client.post(f"{API}/modules/earthquake/run", json=body).json()
    assert_valid(run, "module-run-result")
    events = {(e["objectId"], e["event"], e.get("targetId")) for e in run["events"]}
    assert ("obj_01", "tip", None) in events
    assert ("obj_01", "path_obstructed", "door_01") in events


def test_a_photo_still_starts_from_the_boxes_room(client: TestClient) -> None:
    png = b"\x89PNG\r\n\x1a\n" + b"x" * 64
    analysis = client.post(
        f"{API}/rooms/analyze", files={"image": ("r.png", png, "image/png")}
    ).json()
    twin = client.get(f"{API}/rooms/{analysis['sessionId']}").json()
    assert twin == {**contracts.fixture("demo-room"), "sessionId": analysis["sessionId"]}
