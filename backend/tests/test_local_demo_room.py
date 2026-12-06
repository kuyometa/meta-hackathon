"""SAFETWIN_DEMO_ROOM_DIR: "Use the demo room" serves a room kept outside the repo."""

from __future__ import annotations

import hashlib
import json
import shutil

from fastapi.testclient import TestClient

from app.config import Settings
from app.contracts import DEMO_ROOM_DIR, fixture
from app.main import create_app

API = "/api/v1"


def use_demo(client: TestClient) -> dict:
    return client.post(f"{API}/rooms/analyze", files={"useDemo": (None, "true")}).json()


def test_unset_serves_demo_v3(settings: Settings) -> None:
    analysis = use_demo(TestClient(create_app(settings)))
    assert analysis["sessionId"] == fixture("demo-v3/room-session")["sessionId"]


def test_a_local_room_is_served_with_its_meshes(settings: Settings, tmp_path) -> None:
    room = fixture("demo-v3/room-session")
    room["sessionId"] = "sess_lobby_test_01"
    room["objects"] = room["objects"][:2]
    (tmp_path / "glb").mkdir()
    for obj in room["objects"]:
        glb = (DEMO_ROOM_DIR / "glb" / f"{obj['id']}.glb").read_bytes()
        (tmp_path / "glb" / f"{obj['id']}.glb").write_bytes(glb)
        assert obj["asset"]["url"].endswith(hashlib.sha256(glb).hexdigest()[:24])
    (tmp_path / "room-session.json").write_text(json.dumps(room), encoding="utf-8")

    client = TestClient(
        create_app(settings.model_copy(update={"safetwin_demo_room_dir": tmp_path}))
    )
    analysis = use_demo(client)
    assert analysis["sessionId"] == "sess_lobby_test_01"
    assert [o["id"] for o in analysis["objects"]] == [o["id"] for o in room["objects"]]
    twin = client.get(f"{API}/rooms/sess_lobby_test_01").json()
    assert {o["asset"]["kind"] for o in twin["objects"]} == {"sam3d"}  # meshes found
    for obj in twin["objects"]:
        url = obj["asset"]["url"].removeprefix("/api/v1/")
        assert client.get(f"{API}/{url}").status_code == 200
    shutil.rmtree(tmp_path / "glb")
