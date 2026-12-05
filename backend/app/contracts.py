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
# "Use the demo room" (#127): the canonical demo room demo-v2 (#80, #121), served straight
# from its folder: the metric twin, its SAM 3D meshes and its Strong runs with their poses.
DEMO_ROOM_DIR = FIXTURES_DIR / "demo-v2"
SCANNED_ROOM = "demo-v2/room-session"
SCANNED_GLB_DIR = DEMO_ROOM_DIR / "glb"
# The pre-computed physics_mujoco runs: (request, result) fixture names, Strong shake.
DEMO_RUNS = tuple(
    (f"demo-v2/earthquake.run-request.strong.{name}", f"demo-v2/earthquake.run.strong.{name}")
    for name in ("baseline", "anchor-bookshelf", "fixed")
)


@lru_cache
def _load(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def fixture(name: str) -> Any:
    """Return a deep copy of ``contracts/fixtures/<name>.json``."""
    return copy.deepcopy(_load(FIXTURES_DIR / f"{name}.json"))


def scanned_glbs() -> list[bytes]:
    """The scanned room's meshes (``demo35/glb``); empty when the folder is missing."""
    if not SCANNED_GLB_DIR.is_dir():
        return []
    return [p.read_bytes() for p in sorted(SCANNED_GLB_DIR.glob("*.glb"))]
