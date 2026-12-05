"""Per-call cache in front of fal (cost guard, #79, ADR-0003).

The twin cache in :mod:`app.jobs.reconstruct` keys on photo + *whole* prompt list, so one
new prompt would repeat every paid call. This layer caches each fal call on its own:

* SAM 3 ``detect``: image + prompt;
* SAM 3D ``reconstruct``: image + the ordered mask list (``object_index`` refers to it);
* ``download``: the file URL (fal's CDN files are not kept forever).

Only successful responses are stored, so a failed call is never served from the cache.
Files hold raw fal responses (URLs, poses), never the photo or a key.
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

from app.adapters.fal_sam import FalClient


def _h(*parts: str) -> str:
    return hashlib.sha256("\x1f".join(parts).encode()).hexdigest()[:24]


class CachingFal:
    """Same interface as :class:`FalClient`; ``inner`` is only called on a miss."""

    def __init__(self, inner: FalClient, cache_dir: Path) -> None:
        self._inner = inner
        self._dir = cache_dir
        self.hits = 0
        self.misses = 0
        self.detector = getattr(inner, "detector", None)

    def detect(self, image_uri: str, prompt: str) -> dict[str, Any]:
        # Clients without a version are the single-mask SAM 3 requests of #35/#79.
        version = getattr(self._inner, "detect_version", None)
        parts = (image_uri, prompt) if version is None else (version, image_uri, prompt)
        path = self._dir / f"sam3_{_h(*parts)}.json"
        return self._json(path, lambda: self._inner.detect(image_uri, prompt))

    def reconstruct(self, image_uri: str, mask_urls: list[str]) -> dict[str, Any]:
        path = self._dir / f"sam3d_{_h(image_uri, *mask_urls)}.json"
        return self._json(path, lambda: self._inner.reconstruct(image_uri, mask_urls))

    def download(self, url: str, **kwargs: Any) -> bytes:
        path = self._dir / "files" / _h(url)
        if path.is_file():
            self.hits += 1
            return path.read_bytes()
        self.misses += 1
        data = self._inner.download(url, **kwargs)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        return data

    def _json(self, path: Path, call: Any) -> dict[str, Any]:
        if path.is_file():
            try:
                cached = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                cached = None
            if isinstance(cached, dict):
                self.hits += 1
                return cached
        self.misses += 1
        response = call()
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(response), encoding="utf-8")
        return response
