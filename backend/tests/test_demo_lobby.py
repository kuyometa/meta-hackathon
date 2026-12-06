"""The office lobby, a second recorded room (#194): contracts/fixtures/demo-lobby/."""

from __future__ import annotations

import hashlib
import json

import pytest

from app.contracts import CONTRACTS_DIR, DEMO_ROOM_DIR
from tests.schema_check import assert_valid
from tests.test_mujoco_serving import assert_poses

LOBBY = CONTRACTS_DIR / "fixtures" / "demo-lobby"
LEVELS = json.loads((LOBBY / "levels.json").read_text("utf-8"))["levels"]
V3_LEVELS = json.loads((DEMO_ROOM_DIR / "levels.json").read_text("utf-8"))["levels"]


def load(name: str) -> dict:
    return json.loads((LOBBY / name).read_text("utf-8"))


def test_twin_is_valid_and_has_a_mesh_per_object() -> None:
    twin = load("room-session.json")
    assert_valid(twin, "room-session")
    for obj in twin["objects"]:
        glb = (LOBBY / "glb" / f"{obj['id']}.glb").read_bytes()
        assert len(glb) <= 2 * 1024 * 1024
        assert obj["asset"]["url"].endswith(hashlib.sha256(glb).hexdigest()[:24])


def test_no_photo_in_the_folder() -> None:
    assert not [
        p for p in LOBBY.rglob("*") if p.suffix.lower() in {".jpg", ".jpeg", ".png", ".heic"}
    ]


def test_sha256sums_match() -> None:
    for line in (LOBBY / "SHA256SUMS").read_text("utf-8").splitlines():
        digest, name = line.split(" *", 1)
        assert hashlib.sha256((LOBBY / name).read_bytes()).hexdigest() == digest, name


def test_levels_match_demo_v3_stops() -> None:
    keys = ("stop", "words", "mmi", "peakFloorAccelG", "scenarioId", "scenarioLabel")
    assert [{k: lv[k] for k in keys} for lv in LEVELS] == [
        {k: lv[k] for k in keys} for lv in V3_LEVELS
    ]


@pytest.mark.parametrize("level", LEVELS, ids=lambda lv: lv["words"])
def test_each_stop_has_valid_runs_poses_and_comparisons(level: dict) -> None:
    session = load("room-session.json")["sessionId"]
    assert set(level["runs"]) == {"baseline", "anchor-booth", "fixed"}
    for entry in level["runs"].values():
        request, run = load(entry["request"]), load(entry["run"])
        assert_valid(request, "module-run-request")
        assert_valid(run, "module-run-result")
        assert request["sessionId"] == session
        assert run["runId"] == entry["runId"]
        assert run["scenario"]["id"] == level["scenarioId"]
        assert_poses(load(entry["poses"]))
    for name in level["comparisons"].values():
        assert_valid(load(name), "comparison-result")


def test_violent_story_booth_tips_and_the_fixes_clear_the_door() -> None:
    violent = next(lv for lv in LEVELS if lv["words"] == "Violent")
    runs = {k: load(v["run"]) for k, v in violent["runs"].items()}

    def tipped(run: dict) -> set[str]:
        return {e["objectId"] for e in run["events"] if e["event"] == "tip"}

    assert "obj_03" in tipped(runs["baseline"])
    assert "obj_03" not in tipped(runs["anchor-booth"])
    assert runs["baseline"]["summary"]["blockedRoutes"] == ["door_02"]
    assert runs["fixed"]["summary"]["blockedRoutes"] == []


@pytest.mark.parametrize("module", ["child_safety", "accessibility"])
def test_rule_module_runs_are_valid(module: str) -> None:
    for name in ("baseline", "fixed"):
        assert_valid(load(f"{module}.run-request.{name}.json"), "module-run-request")
        assert_valid(load(f"{module}.run.{name}.json"), "module-run-result")
    assert not load("child_safety.run.fixed.json")["findings"]
