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


@lru_cache
def _load(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def fixture(name: str) -> Any:
    """Return a deep copy of ``contracts/fixtures/<name>.json``."""
    return copy.deepcopy(_load(FIXTURES_DIR / f"{name}.json"))
