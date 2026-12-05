"""fal.ai adapter for SAM 3 detection and SAM 3D objects (ADR-0003, #34).

Uses fal's REST queue API (submit → status → result) with explicit timeouts:

* ``fal-ai/sam-3-1/image`` (default, ADR-0006) or ``fal-ai/sam-3/image``
  (``SAM_DETECTOR=sam3``): one call **per prompt** (``include_boxes``,
  ``include_scores``, ``apply_mask: false``, ``return_multiple_masks`` up to
  ``MAX_MASKS``: without it fal returns a single mask per prompt, #104). The response has
  ``metadata[{index, score, box}]`` and ``masks[{url}]`` in the same index order.
* ``fal-ai/sam-3/3d-objects``: one call with ``mask_urls`` (**one per object**),
  ``export_textured_glb: true``, ``seed: 42``. We read ``individual_glbs`` and
  ``metadata[{translation, scale, rotation}]``.

Never ``box_prompts`` with several boxes (fal collapses them into one object) and never
the combined ``model_glb`` (objects overlap). ``FAL_KEY`` is sent only to
``queue.fal.run`` and never logged or returned.
"""

from __future__ import annotations

import time
from collections.abc import Callable
from typing import Any

import httpx

QUEUE_BASE = "https://queue.fal.run"
SAM3_IMAGE = "fal-ai/sam-3/image"
SAM31_IMAGE = "fal-ai/sam-3-1/image"  # ADR-0006 / #106: the default detector
DETECTORS = {"sam31": SAM31_IMAGE, "sam3": SAM3_IMAGE}
# Every instance of a prompt (#104): fal returns one mask per prompt unless asked.
MAX_MASKS = 12
SAM3_3D = "fal-ai/sam-3/3d-objects"
SEED = 42
MAX_GLB_BYTES = 8 * 1024 * 1024
_REQUEST_TIMEOUT = httpx.Timeout(30.0, connect=10.0)


class FalError(Exception):
    """A fal call failed. ``code`` is a spec §7 error code; the message is user-safe."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


class FalClient:
    def __init__(
        self,
        key: str,
        *,
        timeout_s: float = 300.0,
        poll_s: float = 2.0,
        http: httpx.Client | None = None,
        sleep: Callable[[float], None] = time.sleep,
        clock: Callable[[], float] = time.monotonic,
        detector: str = "sam31",
    ) -> None:
        self._auth = {"Authorization": f"Key {key}"}
        self.detector = detector if detector in DETECTORS else "sam31"
        # Part of the per-call cache key: another detector or request is another answer.
        self.detect_version = f"{DETECTORS[self.detector]}|multi{MAX_MASKS}"
        self._timeout_s = timeout_s
        self._poll_s = poll_s
        self._http = http or httpx.Client(timeout=_REQUEST_TIMEOUT, follow_redirects=False)
        self._sleep = sleep
        self._clock = clock

    def __repr__(self) -> str:  # never show the key
        return "FalClient(key=***)"

    # --- model calls --------------------------------------------------------------------

    def detect(self, image_uri: str, prompt: str) -> dict[str, Any]:
        return self.run(
            DETECTORS[self.detector],
            {
                "image_url": image_uri,
                "prompt": prompt,
                "include_boxes": True,
                "include_scores": True,
                "apply_mask": False,
                "return_multiple_masks": True,
                "max_masks": MAX_MASKS,
            },
        )

    def reconstruct(self, image_uri: str, mask_urls: list[str]) -> dict[str, Any]:
        return self.run(
            SAM3_3D,
            {
                "image_url": image_uri,
                "mask_urls": mask_urls,
                "export_textured_glb": True,
                "seed": SEED,
            },
        )

    # --- queue API ----------------------------------------------------------------------

    def run(self, model: str, payload: dict[str, Any]) -> dict[str, Any]:
        deadline = self._clock() + self._timeout_s
        submitted = self._json("POST", f"{QUEUE_BASE}/{model}", json=payload)
        status_url = _queue_url(submitted.get("status_url"))
        response_url = _queue_url(submitted.get("response_url"))
        while True:
            status = str(self._json("GET", status_url).get("status", "")).upper()
            if status == "COMPLETED":
                return self._json("GET", response_url)
            if status not in {"IN_QUEUE", "IN_PROGRESS"}:
                raise FalError("MODEL_ERROR", "The 3D service returned an unexpected status.")
            if self._clock() >= deadline:
                raise FalError("MODEL_TIMEOUT", "The 3D service took too long.")
            self._sleep(self._poll_s)

    def download(self, url: str, *, max_bytes: int = MAX_GLB_BYTES) -> bytes:
        """Fetch a result file (no auth header). Only https; size-capped."""
        if not isinstance(url, str) or not url.startswith("https://"):
            raise FalError("MODEL_ERROR", "The 3D service returned an invalid file link.")
        try:
            with self._http.stream("GET", url) as response:
                if response.status_code != 200:
                    raise FalError("MODEL_ERROR", "A 3D file could not be downloaded.")
                data = bytearray()
                for chunk in response.iter_bytes():
                    data += chunk
                    if len(data) > max_bytes:
                        raise FalError("MODEL_ERROR", "A 3D file was larger than allowed.")
                return bytes(data)
        except httpx.TimeoutException as exc:
            raise FalError("MODEL_TIMEOUT", "A 3D file download timed out.") from exc
        except httpx.HTTPError as exc:
            raise FalError("MODEL_ERROR", "A 3D file could not be downloaded.") from exc

    def _json(self, method: str, url: str, **kwargs: Any) -> dict[str, Any]:
        try:
            response = self._http.request(method, url, headers=self._auth, **kwargs)
        except httpx.TimeoutException as exc:
            raise FalError("MODEL_TIMEOUT", "The 3D service did not answer in time.") from exc
        except httpx.HTTPError as exc:
            raise FalError("MODEL_ERROR", "The 3D service could not be reached.") from exc
        if response.status_code == 429:
            raise FalError("RATE_LIMITED", "The 3D service is busy. Please try again shortly.")
        if response.status_code >= 400:
            raise FalError("MODEL_ERROR", f"The 3D service returned HTTP {response.status_code}.")
        try:
            body = response.json()
        except ValueError as exc:
            raise FalError("MODEL_ERROR", "The 3D service returned invalid data.") from exc
        if not isinstance(body, dict):
            raise FalError("MODEL_ERROR", "The 3D service returned invalid data.")
        return body


def _queue_url(url: Any) -> str:
    # The key is only ever sent to fal's queue host.
    if not isinstance(url, str) or not url.startswith(f"{QUEUE_BASE}/"):
        raise FalError("MODEL_ERROR", "The 3D service returned an invalid queue link.")
    return url


def mask_url(masks: list[Any], index: int) -> str | None:
    if not 0 <= index < len(masks):
        return None
    item = masks[index]
    url = item.get("url") if isinstance(item, dict) else item
    return url if isinstance(url, str) else None


def glb_url(item: Any) -> str | None:
    url = item.get("url") if isinstance(item, dict) else item
    return url if isinstance(url, str) else None
