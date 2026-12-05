"""fal adapter against a mock transport: queue flow, payloads, timeouts, key safety."""

from __future__ import annotations

import json

import httpx
import pytest

from app.adapters.fal_sam import (
    MAX_MASKS,
    QUEUE_BASE,
    SAM3_3D,
    SAM3_IMAGE,
    SAM31_IMAGE,
    FalClient,
    FalError,
)

KEY = "fal-test-key-123"


class FakeClock:
    def __init__(self) -> None:
        self.now = 0.0

    def __call__(self) -> float:
        return self.now

    def sleep(self, seconds: float) -> None:
        self.now += seconds


def make_client(handler, *, timeout_s: float = 60.0) -> tuple[FalClient, list[httpx.Request]]:
    seen: list[httpx.Request] = []

    def record(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return handler(request)

    clock = FakeClock()
    client = FalClient(
        KEY,
        timeout_s=timeout_s,
        poll_s=1.0,
        http=httpx.Client(transport=httpx.MockTransport(record)),
        sleep=clock.sleep,
        clock=clock,
    )
    return client, seen


def queue_handler(model: str, result: dict, statuses=("IN_QUEUE", "IN_PROGRESS", "COMPLETED")):
    remaining = list(statuses)
    base = f"{QUEUE_BASE}/{model}/requests/req_1"

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if request.method == "POST" and url == f"{QUEUE_BASE}/{model}":
            return httpx.Response(
                200, json={"request_id": "req_1", "status_url": f"{base}/status",
                           "response_url": base},
            )  # fmt: skip
        if url == f"{base}/status":
            return httpx.Response(200, json={"status": remaining.pop(0)})
        if url == base:
            return httpx.Response(200, json=result)
        return httpx.Response(404)

    return handler


def test_detect_uses_the_queue_with_the_issue_payload() -> None:
    result = {"metadata": [{"index": 0, "score": 0.9, "box": [0.5, 0.5, 0.2, 0.2]}]}
    client, seen = make_client(queue_handler(SAM31_IMAGE, result))
    assert client.detect("data:image/png;base64,AAAA", "sofa") == result

    submit = json.loads(seen[0].content)
    assert submit == {
        "image_url": "data:image/png;base64,AAAA",
        "prompt": "sofa",
        "include_boxes": True,
        "include_scores": True,
        "apply_mask": False,
        "return_multiple_masks": True,  # every instance, not one mask per prompt (#104)
        "max_masks": MAX_MASKS,
    }
    assert "box_prompts" not in submit
    assert all(r.headers["Authorization"] == f"Key {KEY}" for r in seen)
    assert [r.method for r in seen] == ["POST", "GET", "GET", "GET", "GET"]


def test_reconstruct_sends_one_mask_url_per_object() -> None:
    client, seen = make_client(queue_handler(SAM3_3D, {"individual_glbs": []}))
    client.reconstruct("data:image/png;base64,AAAA", ["https://m/0.png", "https://m/1.png"])
    submit = json.loads(seen[0].content)
    assert submit["mask_urls"] == ["https://m/0.png", "https://m/1.png"]
    assert submit["export_textured_glb"] is True
    assert submit["seed"] == 42
    assert "box_prompts" not in submit


def test_timeout_while_queued() -> None:
    client, _ = make_client(
        queue_handler(SAM31_IMAGE, {}, statuses=["IN_QUEUE"] * 100), timeout_s=5.0
    )
    with pytest.raises(FalError) as info:
        client.detect("data:,", "sofa")
    assert info.value.code == "MODEL_TIMEOUT"


@pytest.mark.parametrize(("status", "code"), [(429, "RATE_LIMITED"), (500, "MODEL_ERROR")])
def test_http_errors_map_to_error_codes(status: int, code: str) -> None:
    client, _ = make_client(lambda request: httpx.Response(status, json={"detail": KEY}))
    with pytest.raises(FalError) as info:
        client.detect("data:,", "sofa")
    assert info.value.code == code
    assert KEY not in str(info.value)


def test_key_is_never_sent_outside_the_queue_host() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.method == "POST":
            return httpx.Response(
                200, json={"status_url": "https://evil.example/status",
                           "response_url": "https://evil.example/r"},
            )  # fmt: skip
        return httpx.Response(200, json={"status": "COMPLETED"})

    client, seen = make_client(handler)
    with pytest.raises(FalError):
        client.detect("data:,", "sofa")
    assert [str(r.url) for r in seen] == [f"{QUEUE_BASE}/{SAM31_IMAGE}"]


def test_download_is_https_only_size_capped_and_unauthenticated() -> None:
    client, seen = make_client(lambda request: httpx.Response(200, content=b"x" * 100))
    assert client.download("https://v3.fal.media/f.glb") == b"x" * 100
    assert "Authorization" not in seen[0].headers
    with pytest.raises(FalError):
        client.download("http://v3.fal.media/f.glb")
    with pytest.raises(FalError):
        client.download("https://v3.fal.media/f.glb", max_bytes=10)


def test_repr_hides_the_key() -> None:
    client, _ = make_client(lambda request: httpx.Response(200))
    assert KEY not in repr(client)


def test_the_sam3_detector_stays_available_as_a_fallback() -> None:
    result = {"metadata": []}
    handler = queue_handler(SAM3_IMAGE, result)
    client, seen = make_client(handler)
    client = FalClient(KEY, http=client._http, sleep=lambda s: None, detector="sam3")
    client.detect("data:image/png;base64,AAAA", "sofa")
    assert str(seen[-5].url) == f"{QUEUE_BASE}/{SAM3_IMAGE}"
    assert client.detect_version.startswith(SAM3_IMAGE)
