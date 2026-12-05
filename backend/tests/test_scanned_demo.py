"""'Use the demo room' serves the canonical demo room demo-v2 with its real meshes (#127)."""

from __future__ import annotations

from fastapi.testclient import TestClient

from app import contracts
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
    assert [o["label"] for o in analysis["objects"]][:3] == ["bookshelf", "desk", "wooden_chair"]

    twin = client.get(f"{API}/rooms/{analysis['sessionId']}").json()
    assert_valid(twin, "room-session")
    assert twin["provenance"]["pipelineSource"] == "demo"
    assert [o["id"] for o in twin["openings"]] == ["door_01"]
    assert len(twin["objects"]) == 10
    demo = contracts.fixture(contracts.SCANNED_ROOM)
    assert [o["transform"] for o in twin["objects"]] == [o["transform"] for o in demo["objects"]]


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


def test_a_photo_still_starts_from_the_boxes_room(client: TestClient) -> None:
    png = b"\x89PNG\r\n\x1a\n" + b"x" * 64
    analysis = client.post(
        f"{API}/rooms/analyze", files={"image": ("r.png", png, "image/png")}
    ).json()
    twin = client.get(f"{API}/rooms/{analysis['sessionId']}").json()
    assert twin == {**contracts.fixture("demo-room"), "sessionId": analysis["sessionId"]}


def test_the_demo_room_keeps_its_own_session_id(client: TestClient) -> None:
    """The app knows demo-v2's sessionId and then sends the recorded requests (#127)."""
    demo_id = contracts.fixture(contracts.SCANNED_ROOM)["sessionId"]
    first = use_demo(client)
    assert first["sessionId"] == demo_id
    again = client.post(
        f"{API}/rooms/analyze",
        files={"useDemo": (None, "true"), "sessionId": (None, "sess_someone_else")},
    ).json()
    assert again["sessionId"] == demo_id
    twin = client.get(f"{API}/rooms/{demo_id}").json()
    assert twin["sessionId"] == demo_id
