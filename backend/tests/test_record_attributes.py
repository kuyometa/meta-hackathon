"""Recording attribute estimates in batches for the Glimmer windows (#28, window 1 lessons)."""

from __future__ import annotations

import argparse
import json
import re

import pytest

from app.adapters.glimmer import GlimmerError
from app.agent import record
from app.attributes import estimate
from app.config import Settings
from tests.test_attributes import good, objs

LABELS = ("bookshelf", "bed", "desk", "office chair", "armchair", "rug", "curtain")


class BatchGlimmer:
    """Answers each call with valid estimates for the ids in its prompt; can fail calls."""

    def __init__(self, fail_calls: set[int] = frozenset()) -> None:
        self.calls = 0
        self.fail_calls = fail_calls
        self.batches: list[list[str]] = []

    def complete(self, prompt: str, *, image, timeout_s: float):
        self.calls += 1
        ids = sorted(set(re.findall(r"obj_\d+", prompt)))
        self.batches.append(ids)
        if self.calls in self.fail_calls:
            raise GlimmerError("Glimmer reply was cut off at max_tokens")
        return {"objects": [good(i) for i in ids]}


@pytest.fixture
def setup(settings: Settings, tmp_path, monkeypatch):
    objects_path = tmp_path / "room.json"
    objects_path.write_text(json.dumps({"objects": objs(*LABELS)}), encoding="utf-8")
    fake = BatchGlimmer()
    monkeypatch.setattr(record, "_client", lambda s, m: type("C", (), {"model": "fake"})())
    monkeypatch.setattr(record, "GlimmerAttributeModel", lambda client: fake)

    def run(batch_size: int = 3) -> int:
        args = argparse.Namespace(
            objects=str(objects_path), timeout=30.0, max_tokens=500, batch_size=batch_size
        )
        return record.record_attributes(args, settings)

    return run, fake, settings.recordings_dir / "attributes.json"


def test_objects_are_sent_in_batches_and_all_recorded(setup) -> None:
    run, fake, out = setup
    assert run(batch_size=3) == 0
    assert [len(b) for b in fake.batches] == [3, 3, 1]
    saved = json.loads(out.read_text("utf-8"))
    assert sorted(o["id"] for o in saved["objects"]) == [f"obj_{i:02d}" for i in range(1, 8)]
    assert saved["modelRun"]["status"] == "cached" and len(saved["batches"]) == 3


def test_a_failed_batch_keeps_the_others_and_the_next_run_only_asks_for_it(setup) -> None:
    run, fake, out = setup
    fake.fail_calls = {2}  # the second batch is cut off
    assert run(batch_size=3) == 1
    kept = {o["id"] for o in json.loads(out.read_text("utf-8"))["objects"]}
    assert kept == {"obj_01", "obj_02", "obj_03", "obj_07"}

    fake.fail_calls, fake.batches = set(), []
    assert run(batch_size=3) == 0
    assert fake.batches == [["obj_04", "obj_05", "obj_06"]]
    saved = json.loads(out.read_text("utf-8"))["objects"]
    assert sorted(o["id"] for o in saved) == [f"obj_{i:02d}" for i in range(1, 8)]


def test_the_reason_of_an_adapter_error_is_kept(caplog) -> None:
    fake = BatchGlimmer(fail_calls={1})
    with caplog.at_level("WARNING"):
        result = estimate(objs("bed"), model=fake, timeout_s=5)
    assert result.model_run["status"] == "degraded"
    assert "GlimmerError: Glimmer reply was cut off at max_tokens" in caplog.text


def test_third_party_error_messages_are_not_logged(caplog) -> None:
    class Leaky:
        def complete(self, prompt, *, image, timeout_s):
            raise RuntimeError("https://secret.example/?token=abc")

    with caplog.at_level("WARNING"):
        estimate(objs("bed"), model=Leaky(), timeout_s=5)
    assert "RuntimeError" in caplog.text and "secret" not in caplog.text
