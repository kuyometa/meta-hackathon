from __future__ import annotations

from concurrent.futures import Executor, Future
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app

MODEL_ENV_VARS = (
    "GLIMMER_BASE_URL",
    "GLIMMER_MODEL",
    "MODEL_API_KEY",
    "SAM3D_API_KEY",
    "MODEL_PROVIDER",
    "FAL_KEY",
    "LIVE_3D",
    "DATA_DIR",
    "RECONSTRUCT_PROMPTS",
)


class InlineExecutor(Executor):
    """Runs submitted work immediately, so a job is finished when POST returns."""

    def submit(self, fn, /, *args, **kwargs) -> Future:  # type: ignore[override]
        future: Future = Future()
        try:
            future.set_result(fn(*args, **kwargs))
        except Exception as exc:  # noqa: BLE001
            future.set_exception(exc)
        return future


class HeldExecutor(Executor):
    """Never runs the work: jobs stay queued (to test the in-progress shape)."""

    def __init__(self) -> None:
        self.submitted: list = []

    def submit(self, fn, /, *args, **kwargs) -> Future:  # type: ignore[override]
        self.submitted.append((fn, args, kwargs))
        return Future()


@pytest.fixture
def clean_env(monkeypatch: pytest.MonkeyPatch) -> pytest.MonkeyPatch:
    for name in MODEL_ENV_VARS:
        monkeypatch.delenv(name, raising=False)
    return monkeypatch


@pytest.fixture
def settings(clean_env: pytest.MonkeyPatch, tmp_path: Path) -> Settings:
    return Settings(_env_file=None, data_dir=tmp_path / "data")


@pytest.fixture
def client(settings: Settings) -> TestClient:
    return TestClient(create_app(settings, executor=InlineExecutor()))
