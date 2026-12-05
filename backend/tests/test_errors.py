from __future__ import annotations

import pytest
from fastapi import Body
from fastapi.testclient import TestClient

from app.config import Settings
from app.errors import ApiError
from app.main import create_app

ENVELOPE_KEYS = {"code", "message", "retryable", "fallbackAvailable", "requestId"}


def assert_envelope(body: dict, code: str) -> dict:
    assert set(body) == {"error"}
    error = body["error"]
    assert set(error) == ENVELOPE_KEYS
    assert error["code"] == code
    assert isinstance(error["message"], str) and error["message"]
    assert isinstance(error["retryable"], bool)
    assert isinstance(error["fallbackAvailable"], bool)
    assert error["requestId"].startswith("req_")
    return error


@pytest.fixture
def error_client(settings: Settings) -> TestClient:
    app = create_app(settings)

    @app.get("/api/v1/_test/api-error")
    async def raise_api_error() -> None:
        raise ApiError(
            504,
            "MODEL_TIMEOUT",
            "Image analysis could not be completed right now.",
            retryable=True,
            fallback_available=True,
        )

    @app.get("/api/v1/_test/crash")
    async def crash() -> None:
        raise RuntimeError("secret internals: MODEL_API_KEY=abc123 at /srv/app.py line 42")

    @app.post("/api/v1/_test/echo")
    async def echo(count: int = Body(..., embed=True)) -> dict[str, int]:
        return {"count": count}

    return TestClient(app, raise_server_exceptions=False)


def test_unknown_route_returns_not_found_envelope(client: TestClient) -> None:
    response = client.get("/api/v1/does-not-exist")

    assert response.status_code == 404
    error = assert_envelope(response.json(), "NOT_FOUND")
    assert response.headers["X-Request-ID"] == error["requestId"]


def test_wrong_method_returns_envelope(client: TestClient) -> None:
    response = client.post("/api/v1/health")

    assert response.status_code == 405
    assert_envelope(response.json(), "METHOD_NOT_ALLOWED")


def test_api_error_maps_to_envelope(error_client: TestClient) -> None:
    response = error_client.get("/api/v1/_test/api-error")

    assert response.status_code == 504
    error = assert_envelope(response.json(), "MODEL_TIMEOUT")
    assert error["retryable"] is True
    assert error["fallbackAvailable"] is True
    assert error["message"] == "Image analysis could not be completed right now."


def test_validation_error_is_invalid_input_without_echoing_values(
    error_client: TestClient,
) -> None:
    response = error_client.post("/api/v1/_test/echo", json={"count": "not-a-number-xyz"})

    assert response.status_code == 400
    error = assert_envelope(response.json(), "INVALID_INPUT")
    assert "count" in error["message"]
    assert "not-a-number-xyz" not in response.text


def test_unhandled_exception_hides_internals(error_client: TestClient) -> None:
    response = error_client.get("/api/v1/_test/crash")

    assert response.status_code == 500
    error = assert_envelope(response.json(), "INTERNAL_ERROR")
    assert error["retryable"] is True
    for leaked in ("secret", "abc123", "Traceback", "RuntimeError", "app.py"):
        assert leaked not in response.text
