"""Module runs with a result cache, and before/after comparison (spec §7.5, §7.7).

A run depends only on the twin and the request (engines are seeded), so the same twin +
request is served from the cache and labelled ``source: cached_run``. That keeps the demo
room fast when the engine is slow (``physics_mujoco``) and stays honest about it.

``compare`` runs the baseline (no interventions) and the given interventions on the same
twin, scenario, seed and profile, and lists what changed. The ``simulation/`` library is
called only through ``app.simulation``.
"""

from __future__ import annotations

import copy
import hashlib
import json
import threading
from collections import OrderedDict
from typing import Any

from app import simulation
from app.contracts import fixture
from app.errors import ApiError

MAX_CACHED_RUNS = 64
CACHED = "cached_run"

_SAME = "Same module, scenario, seed, engine, profile and room scale; only interventions differ."


class RunCache:
    def __init__(self, max_items: int = MAX_CACHED_RUNS) -> None:
        self._items: OrderedDict[str, dict[str, Any]] = OrderedDict()
        self._max = max_items
        self._lock = threading.Lock()

    @staticmethod
    def key(
        module_id: str, twin: dict[str, Any], request: dict[str, Any], engine: str | None = None
    ) -> str:
        # sessionId and apiVersion do not change the physics; everything else does.
        relevant = {k: v for k, v in request.items() if k not in ("sessionId", "apiVersion")}
        room = {k: v for k, v in twin.items() if k not in ("sessionId", "provenance")}
        # The engine is not in the request (SAFETWIN_ENGINE), so it is part of the key: a
        # physics_shake result is never served for a physics_mujoco run or vice versa.
        blob = json.dumps(
            [module_id, engine, room, relevant], sort_keys=True, separators=(",", ":")
        )
        return hashlib.sha256(blob.encode("utf-8")).hexdigest()

    def get(self, key: str) -> dict[str, Any] | None:
        with self._lock:
            hit = self._items.get(key)
            if hit is None:
                return None
            self._items.move_to_end(key)
            return copy.deepcopy(hit)

    def put(self, key: str, result: dict[str, Any]) -> None:
        with self._lock:
            self._items[key] = copy.deepcopy(result)
            self._items.move_to_end(key)
            while len(self._items) > self._max:
                self._items.popitem(last=False)


def run(
    cache: RunCache,
    module_id: str,
    twin: dict[str, Any],
    request: dict[str, Any],
    engine: str | None = None,
    extras: dict[str, Any] | None = None,
    poses: Any = None,
) -> dict[str, Any]:
    """``extras``: ``meshes`` / ``cache_dir`` for ``physics_mujoco``; ``poses``: a
    :class:`~app.poses.PoseStore` that keeps the run's keyframes (served after restarts)."""
    key = RunCache.key(module_id, twin, request, engine)
    hit = cache.get(key)
    if hit is not None:
        if hit.get("source") == "engine":
            hit["source"] = CACHED
        return hit
    result = simulation.run_module(module_id, twin, request, engine, extras)
    if poses is not None:
        poses.keep(result)
    if result.get("source") == "engine":  # fixtures stay deterministic_demo
        cache.put(key, result)
    return result


def seed(
    cache: RunCache,
    module_id: str,
    twin: dict[str, Any],
    request: dict[str, Any],
    result: dict[str, Any],
    engines: list[str | None],
) -> None:
    """Put a pre-computed engine result (e.g. #98's scanned-room runs) in the cache for
    every engine setting that would produce it. It is served as ``cached_run``."""
    stored = {**copy.deepcopy(result), "source": CACHED}
    for engine in engines:
        cache.put(RunCache.key(module_id, twin, request, engine), stored)


def compare(
    cache: RunCache,
    module_id: str,
    twin: dict[str, Any],
    request: dict[str, Any],
    names: dict[str, str] | None = None,
    engine: str | None = None,
    extras: dict[str, Any] | None = None,
    poses: Any = None,
) -> dict[str, Any]:
    if not request.get("interventions"):
        raise ApiError(422, "UNPROCESSABLE", "Choose at least one fix to compare.")
    if not simulation.available():
        return _fixture_compare(module_id, request)

    baseline = run(cache, module_id, twin, {**request, "interventions": []}, engine, extras, poses)
    after = run(cache, module_id, twin, request, engine, extras, poses)
    return {
        "apiVersion": "v1",
        "moduleId": module_id,
        "scenario": after.get("scenario"),
        "baseline": baseline,
        "withInterventions": after,
        "diff": diff(baseline, after),
        "assumptions": assumptions(after.get("interventions", []), names or {}),
    }


def _event_key(event: dict[str, Any]) -> tuple[str, str, str | None]:
    # The same thing happening a little earlier or later is not a change.
    return (event["objectId"], event["event"], event.get("targetId"))


def _finding_key(finding: dict[str, Any]) -> tuple[str, str]:
    return (finding["objectId"], finding["rule"])


def diff(before: dict[str, Any], after: dict[str, Any]) -> dict[str, Any]:
    def only_in(a: list[dict], b: list[dict], key: Any) -> list[dict]:
        keys = {key(x) for x in b}
        return [x for x in a if key(x) not in keys]

    result: dict[str, Any] = {
        "removedEvents": only_in(before["events"], after["events"], _event_key),
        "addedEvents": only_in(after["events"], before["events"], _event_key),
        "removedFindings": only_in(before["findings"], after["findings"], _finding_key),
        "addedFindings": only_in(after["findings"], before["findings"], _finding_key),
        "blockedRoutesBefore": before["summary"]["blockedRoutes"],
        "blockedRoutesAfter": after["summary"]["blockedRoutes"],
    }
    if before.get("verification") or after.get("verification"):
        old = {v["objectId"]: v["status"] for v in before.get("verification") or []}
        new = {v["objectId"]: v["status"] for v in after.get("verification") or []}
        result["verificationChanges"] = [
            {
                "objectId": oid,
                "before": old.get(oid, "not_checked"),
                "after": new.get(oid, "not_checked"),
            }
            for oid in sorted(old.keys() | new.keys())
            if old.get(oid, "not_checked") != new.get(oid, "not_checked")
        ]
    return result


def assumptions(interventions: list[dict[str, Any]], names: dict[str, str]) -> list[str]:
    lines = []
    for item in interventions:
        name = names.get(item.get("objectId") or "", "") or "Object"
        if item["type"] == "anchor_assumed":
            lines.append(
                f"{name} anchoring is assumed (anchor_assumed); this does not confirm a real "
                "fix was installed."
            )
        else:
            lines.append(
                f"{item['type']} is assumed for {name.lower()}; this does not confirm it was done."
            )
    return [*lines, _SAME]


def _fixture_compare(module_id: str, request: dict[str, Any]) -> dict[str, Any]:
    demo = fixture("earthquake.compare")
    if (
        module_id == "earthquake"
        and request["interventions"] == demo["withInterventions"]["interventions"]
    ):
        return demo
    raise ApiError(
        422,
        "UNPROCESSABLE",
        "The simulation engine is not available right now. Try the demo room comparison.",
        retryable=True,
        fallback_available=True,
    )
