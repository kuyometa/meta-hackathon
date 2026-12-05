from __future__ import annotations

from fastapi.testclient import TestClient


def test_health_returns_ok_and_api_version(client: TestClient) -> None:
    response = client.get("/api/v1/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "apiVersion": "v1"}
    assert response.headers["X-Request-ID"].startswith("req_")


def test_cors_allows_expo_dev_origin(client: TestClient) -> None:
    response = client.options(
        "/api/v1/health",
        headers={"Origin": "http://localhost:8081", "Access-Control-Request-Method": "GET"},
    )

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://localhost:8081"


def test_cors_allows_lan_origin(client: TestClient) -> None:
    response = client.get("/api/v1/health", headers={"Origin": "http://192.168.1.23:8081"})

    assert response.headers["access-control-allow-origin"] == "http://192.168.1.23:8081"


def test_cors_rejects_public_origin(client: TestClient) -> None:
    response = client.get("/api/v1/health", headers={"Origin": "https://evil.example.com"})

    assert "access-control-allow-origin" not in response.headers
