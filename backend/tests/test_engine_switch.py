"""SAFETWIN_ENGINE: the 20:00 engine switch (#55, leader's follow-up to #72)."""

from __future__ import annotations

import copy
import types

import pytest
from fastapi.testclient import TestClient

from app import simulation
from app.config import Settings
from app.contracts import DEMO_SESSION_ID, fixture
from app.errors import ApiError
from app.main import create_app
from app.runs import RunCache
from tests.schema_check import assert_valid

API = "/api/v1"


def client_with(settings: Settings, engine: str | None) -> TestClient:
    return TestClient(create_app(settings.model_copy(update={"safetwin_engine": engine})))


def run_body(**extra) -> dict:
    body = fixture("earthquake.run-request")
    body["sessionId"] = DEMO_SESSION_ID
    body.update(extra)
    return body


def note_in(result: dict) -> bool:
    return any("fallback engine" in line for line in result["summary"]["limitations"])


# --- with today's library (no engine parameter, module default physics_shake) -------------


def test_shake_requested_runs_shake_without_a_note(settings: Settings) -> None:
    result = (
        client_with(settings, "physics_shake")
        .post(f"{API}/modules/earthquake/run", json=run_body())
        .json()
    )
    assert_valid(result, "module-run-result")
    assert result["engine"] == "physics_shake" and not note_in(result)


def test_mujoco_requested_runs_mujoco_or_says_it_fell_back(settings: Settings) -> None:
    """With mujoco installed the run is physics_mujoco; without it, shake plus a note."""
    result = (
        client_with(settings, "physics_mujoco")
        .post(f"{API}/modules/earthquake/run", json=run_body())
        .json()
    )
    assert_valid(result, "module-run-result")
    if result["engine"] == "physics_mujoco":
        assert not note_in(result)
    else:
        assert result["engine"] == "physics_shake" and note_in(result)


def test_engine_must_be_a_known_name(clean_env) -> None:
    with pytest.raises(ValueError):
        Settings(_env_file=None, safetwin_engine="physics_unknown")
    assert Settings(_env_file=None).safetwin_engine is None


# --- with a library that takes engine= (what #55 adds) ------------------------------------


class Unsupported(ValueError):
    pass


def fake_library(available: set[str]) -> tuple[types.SimpleNamespace, list]:
    calls: list = []

    def run_module(module_id, twin, request, engine=None):
        engine = engine or "physics_mujoco"
        calls.append(engine)
        if engine not in available:
            raise Unsupported(f"engine {engine!r} is not available")
        result = copy.deepcopy(fixture("earthquake.run"))
        result["engine"] = engine
        result["source"] = "engine"
        return result

    lib = types.SimpleNamespace(
        run_module=run_module,
        load_module=lambda module_id: {"engine": "physics_mujoco"},
        UnsupportedEngineError=Unsupported,
        UnknownModuleError=LookupError,
    )
    return lib, calls


def test_engine_is_passed_through(monkeypatch: pytest.MonkeyPatch) -> None:
    lib, calls = fake_library({"physics_mujoco", "physics_shake"})
    monkeypatch.setattr(simulation, "_sim", lib)
    result = simulation.run_module("earthquake", {}, {}, "physics_shake")
    assert calls == ["physics_shake"] and result["engine"] == "physics_shake"
    assert not note_in(result)


def test_missing_mujoco_falls_back_to_shake(monkeypatch: pytest.MonkeyPatch) -> None:
    lib, calls = fake_library({"physics_shake"})
    monkeypatch.setattr(simulation, "_sim", lib)
    for engine in ("physics_mujoco", None):  # explicit, or the module default
        calls.clear()
        result = simulation.run_module("earthquake", {}, {}, engine)
        assert calls[-1] == "physics_shake" and result["engine"] == "physics_shake"
        assert note_in(result)


def test_shake_unavailable_is_a_422(monkeypatch: pytest.MonkeyPatch) -> None:
    lib, _ = fake_library(set())
    monkeypatch.setattr(simulation, "_sim", lib)
    with pytest.raises(ApiError) as err:
        simulation.run_module("earthquake", {}, {}, "physics_shake")
    assert err.value.status_code == 422


# --- cache ---------------------------------------------------------------------------------


def test_cache_key_includes_the_engine() -> None:
    twin, request = fixture("demo-room"), run_body()
    keys = {
        RunCache.key("earthquake", twin, request, e)
        for e in (None, "physics_shake", "physics_mujoco")
    }
    assert len(keys) == 3


def test_a_cached_shake_run_is_never_served_for_mujoco(monkeypatch: pytest.MonkeyPatch) -> None:
    from app import runs

    lib, calls = fake_library({"physics_mujoco", "physics_shake"})
    monkeypatch.setattr(simulation, "_sim", lib)
    cache = RunCache()
    twin = fixture("demo-room")
    first = runs.run(cache, "earthquake", twin, run_body(), "physics_shake")
    other = runs.run(cache, "earthquake", twin, run_body(), "physics_mujoco")
    again = runs.run(cache, "earthquake", twin, run_body(), "physics_shake")
    assert (first["engine"], other["engine"]) == ("physics_shake", "physics_mujoco")
    assert again["source"] == "cached_run" and again["engine"] == "physics_shake"
    assert calls == ["physics_shake", "physics_mujoco"]
