"""Allowlisted agent tools (spec §8). Read-only, bounded, and run by the backend.

At ~3.7 tokens/s (#13) a multi-turn tool loop is far too slow, so the runtime calls the
read tools itself and hands their results to Glimmer in one structured-output request;
Glimmer's reply is the ``create_recommendation_plan`` call. Only these tools exist: the
model cannot run code, fetch URLs or pass unbounded parameters.
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from app.agent.rules import source_library
from app.contracts import fixture

MAX_OBJECTS = 40

# Module intervention -> recommendation actionType. learn_source is always allowed.
_ACTION_OF = {
    "anchor_assumed": "anchor",
    "move_object": "move_object",
    "lower_heavy_items": "lower_heavy_items",
    "keep_exit_clear": "keep_exit_clear",
    "cover_socket": "cover_socket",
    "guard_edge": "guard_edge",
    "remove_trip_hazard": "remove_trip_hazard",
}


def get_room_summary(twin: dict[str, Any]) -> dict[str, Any]:
    objects = []
    for o in twin.get("objects", [])[:MAX_OBJECTS]:
        physics = o.get("physics") or {}
        objects.append(
            {
                "id": o["id"],
                "name": o.get("displayName") or o.get("label"),
                "dimensionsM": {
                    k: (o.get("dimensionsM") or {}).get(k) for k in ("width", "height", "depth")
                },
                "massKg": physics.get("massKg"),
                "contents": physics.get("contents"),
                "anchored": physics.get("anchored", "unknown"),
            }
        )
    room = twin.get("room") or {}
    return {
        "room": room.get("name"),
        "dimensionsM": room.get("dimensionsM"),
        "objects": objects,
        "openings": [{"id": x["id"], "kind": x.get("kind")} for x in twin.get("openings", [])],
    }


def get_run_results(run: dict[str, Any]) -> dict[str, Any]:
    return {
        "engine": run.get("engine"),
        "scenario": run.get("scenario"),
        "interventions": run.get("interventions", []),
        "events": run.get("events", []),
        "findings": run.get("findings", []),
        "verification": run.get("verification", []),
        "blockedRoutes": (run.get("summary") or {}).get("blockedRoutes", []),
        "limitations": (run.get("summary") or {}).get("limitations", []),
    }


def get_sources() -> list[dict[str, Any]]:
    return [{"id": s["id"], "title": s["title"], "publisher": s["publisher"]}
            for s in source_library().values()]  # fmt: skip


def allowed_actions(module_id: str) -> list[str]:
    module = next((m for m in fixture("modules")["modules"] if m["id"] == module_id), {})
    allowed = module.get("allowedInterventions") or module.get("interventions") or []
    types = [i if isinstance(i, str) else i.get("type") for i in allowed]
    actions = {_ACTION_OF[t] for t in types if t in _ACTION_OF}
    return sorted(actions | {"learn_source"})


TOOLS: dict[str, Callable[..., Any]] = {
    "get_room_summary": get_room_summary,
    "get_run_results": get_run_results,
    "get_sources": get_sources,
}
