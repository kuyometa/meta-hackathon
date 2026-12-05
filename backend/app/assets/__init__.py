"""Local store for normalized GLBs, served by ``GET /api/v1/assets/{assetId}``.

Asset ids are content hashes (``ast_<24 hex>``), so the same GLB is stored once and
cached reconstructions keep working across restarts. Files live under ``DATA_DIR``,
outside git.
"""

from __future__ import annotations

import hashlib
import re
from pathlib import Path

ASSET_ID = re.compile(r"^ast_[0-9a-f]{24}$")


class AssetStore:
    def __init__(self, root: Path) -> None:
        self._root = root

    def put(self, glb: bytes) -> str:
        asset_id = f"ast_{hashlib.sha256(glb).hexdigest()[:24]}"
        path = self._file(asset_id)
        if not path.exists():
            path.parent.mkdir(parents=True, exist_ok=True)
            tmp = path.with_suffix(".tmp")
            tmp.write_bytes(glb)
            tmp.replace(path)
        return asset_id

    def path(self, asset_id: str) -> Path | None:
        if not ASSET_ID.match(asset_id):
            return None
        path = self._file(asset_id)
        return path if path.is_file() else None

    def _file(self, asset_id: str) -> Path:
        return self._root / f"{asset_id}.glb"


def asset_url(asset_id: str) -> str:
    return f"/api/v1/assets/{asset_id}"
