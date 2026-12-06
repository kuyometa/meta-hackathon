"""Read-only access to the shared contracts (``contracts/`` at the repo root).

Fixtures are read from ``contracts/fixtures/`` and never copied into ``backend/``. Each
call returns a fresh deep copy, so handlers can change what they get without touching the
cached original.
"""

from __future__ import annotations

import copy
import json
import os
from functools import lru_cache
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
CONTRACTS_DIR = Path(os.environ.get("SAFETWIN_CONTRACTS_DIR", REPO_ROOT / "contracts"))
FIXTURES_DIR = CONTRACTS_DIR / "fixtures"
SCHEMAS_DIR = CONTRACTS_DIR / "schemas"

DEMO_SESSION_ID = "sess_demo_01"
# "Use the demo room" (#127, #154): the canonical demo room demo-v3 (#148, #152), served
# straight from its folder: the metric twin, its SAM 3D meshes and its runs with their poses
# at every slider level (#153). demo-v2 stays in the repo, no longer served.
DEMO_ROOM = "demo-v3"
DEMO_ROOM_DIR = FIXTURES_DIR / DEMO_ROOM
SCANNED_ROOM = f"{DEMO_ROOM}/room-session"
SCANNED_GLB_DIR = DEMO_ROOM_DIR / "glb"


# Rule-check modules with demo-room fixtures: Child Safety (#165), Accessibility (#175).
BETA_MODULES = ("child_safety", "accessibility")


def beta_runs(module_id: str) -> list[tuple[str, str]]:
    """The demo room's (request, run) fixtures of a rule-check module, if present."""
    names = ("baseline", "fixed")
    pairs = [(f"{DEMO_ROOM}/{module_id}.run-request.{n}", f"{DEMO_ROOM}/{module_id}.run.{n}")
             for n in names]  # fmt: skip
    return [p for p in pairs if (FIXTURES_DIR / f"{p[1]}.json").is_file()]


def demo_runs() -> list[tuple[str, str]]:
    """The demo room's pre-computed physics_mujoco runs, as (request, result) fixture names:
    every level in ``levels.json`` (baseline, anchor-bookshelf, fixed). Empty without it."""
    index = DEMO_ROOM_DIR / "levels.json"
    if not index.is_file():
        return []
    pairs = []
    for level in _load(index)["levels"]:
        for run in level["runs"].values():
            pairs.append(
                (
                    f"{DEMO_ROOM}/{run['request'].removesuffix('.json')}",
                    f"{DEMO_ROOM}/{run['run'].removesuffix('.json')}",
                )
            )
    return pairs


@lru_cache
def _load(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def fixture(name: str) -> Any:
    """Return a deep copy of ``contracts/fixtures/<name>.json``."""
    return copy.deepcopy(_load(FIXTURES_DIR / f"{name}.json"))


def local_demo_room(folder: Path | None) -> tuple[dict[str, Any] | None, list[bytes]]:
    """The twin and meshes of a demo room kept outside the repo (SAFETWIN_DEMO_ROOM_DIR)."""
    if folder is None or not (folder / "room-session.json").is_file():
        return None, []
    twin = json.loads((folder / "room-session.json").read_text(encoding="utf-8"))
    glbs = [p.read_bytes() for p in sorted((folder / "glb").glob("*.glb"))]
    return twin, glbs


def scanned_glbs() -> list[bytes]:
    """The scanned room's meshes (``demo35/glb``); empty when the folder is missing."""
    if not SCANNED_GLB_DIR.is_dir():
        return []
    return [p.read_bytes() for p in sorted(SCANNED_GLB_DIR.glob("*.glb"))]
