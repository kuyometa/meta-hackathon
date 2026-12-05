from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app


def test_missing_model_settings_mean_fallback_mode(settings: Settings) -> None:
    assert settings.glimmer_enabled is False
    assert settings.sam_enabled is False
    assert settings.sam3d_enabled is False

    # The app still starts and serves requests without any model configured.
    response = TestClient(create_app(settings)).get("/api/v1/health")
    assert response.status_code == 200


def test_model_settings_are_read_from_env(clean_env: pytest.MonkeyPatch) -> None:
    clean_env.setenv("GLIMMER_BASE_URL", "http://192.168.1.10:8080/v1")
    clean_env.setenv("GLIMMER_MODEL", "muse-glimmer")
    clean_env.setenv("MODEL_API_KEY", "test-model-key")
    clean_env.setenv("SAM3D_API_KEY", "test-sam3d-key")
    clean_env.setenv("MODEL_PROVIDER", "meta")

    settings = Settings(_env_file=None)

    assert settings.glimmer_base_url == "http://192.168.1.10:8080/v1"
    assert settings.glimmer_model == "muse-glimmer"
    assert settings.glimmer_enabled is True
    assert settings.sam_enabled is True
    assert settings.sam3d_enabled is True
    assert settings.model_provider == "meta"


def test_glimmer_needs_both_url_and_model(clean_env: pytest.MonkeyPatch) -> None:
    clean_env.setenv("GLIMMER_BASE_URL", "http://localhost:8080/v1")

    assert Settings(_env_file=None).glimmer_enabled is False


def test_blank_key_counts_as_missing(clean_env: pytest.MonkeyPatch) -> None:
    clean_env.setenv("MODEL_API_KEY", "   ")

    assert Settings(_env_file=None).sam_enabled is False


def test_keys_are_not_exposed_in_repr(clean_env: pytest.MonkeyPatch) -> None:
    clean_env.setenv("MODEL_API_KEY", "super-secret-value")

    assert "super-secret-value" not in repr(Settings(_env_file=None))
