"""``poses.v2`` keyframes for ``physics_mujoco`` runs (``playback.keyframesUrl``, #89).

Where a run's poses come from, in order:

1. the local store (``DATA_DIR/poses/<runId>.json``): written after every MuJoCo run, so a
   cached run still has its poses after a restart;
2. the simulation library's in-process cache (``safetwin_sim.get_poses``);
3. the shared fixtures (``contracts/scene/fixtures/**/*.poses.json`` and the demo room's
   ``contracts/fixtures/demo-v2/*.poses.json``), indexed by their ``runId``, for the
   cached demo runs.

Files hold only simulation output (transforms per object), never photos or keys.
"""

from __future__ import annotations

import json
import logging
import re
from pathlib import Path
from typing import Any

from app import simulation
from app.contracts import CONTRACTS_DIR, DEMO_ROOM_DIR

logger = logging.getLogger("safetwin.poses")

RUN_ID = re.compile(r"^run_[A-Za-z0-9_-]{1,80}$")
SCENE_FIXTURES = CONTRACTS_DIR / "scene" / "fixtures"


class PoseStore:
    def __init__(self, directory: Path) -> None:
        self._dir = directory
        # The demo room's runs keep their poses next to them (demo-v2, #127).
        self._fixtures = {**_index(SCENE_FIXTURES), **_index(DEMO_ROOM_DIR)}

    def put(self, poses: dict[str, Any]) -> None:
        run_id = str(poses.get("runId") or "")
        if not RUN_ID.match(run_id):
            return
        self._dir.mkdir(parents=True, exist_ok=True)
        (self._dir / f"{run_id}.json").write_text(json.dumps(poses), encoding="utf-8")

    def get(self, run_id: str) -> dict[str, Any] | None:
        if not RUN_ID.match(run_id):
            return None
        path = self._dir / f"{run_id}.json"
        if path.is_file():
            return _read(path)
        live = simulation.get_poses(run_id)
        if live is not None:
            self.put(live)
            return live
        fixture = self._fixtures.get(run_id)
        return _read(fixture) if fixture else None

    def keep(self, result: dict[str, Any]) -> None:
        """After a run: store its poses if the engine produced any."""
        playback = result.get("playback") or {}
        if result.get("engine") != "physics_mujoco" or not playback.get("keyframesUrl"):
            return
        poses = simulation.get_poses(result.get("runId", ""))
        if poses is not None:
            self.put(poses)


def _read(path: Path) -> dict[str, Any] | None:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) else None


def _index(root: Path) -> dict[str, Path]:
    found: dict[str, Path] = {}
    if not root.is_dir():
        return found
    for path in sorted(root.rglob("*.poses.json")):
        data = _read(path)
        run_id = (data or {}).get("runId")
        if isinstance(run_id, str):
            found.setdefault(run_id, path)
    logger.info("pose fixtures indexed: %d", len(found))
    return found
