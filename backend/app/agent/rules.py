"""Rule-based fallback: a ``SafetyAnalysis.v1`` built only from simulation events.

Deterministic and model-free. It states what happened in the simulated scenario and
suggests the matching counterfactual fix. It never claims more than the events show, and
it cites only sources from the verified source library.
"""

from __future__ import annotations

import time
from typing import Any

from app.contracts import fixture

API_VERSION = "v1"
MAX_RECOMMENDATIONS = 4

_EVENT_TEXT = {
    "tip": "In this scenario the {name} tipped over.",
    "fall": "In this scenario the {name} fell.",
    "slide": "In this scenario the {name} slid out of place.",
    "wobble": "In this scenario the {name} wobbled but stayed upright.",
    "path_obstructed": "In this scenario the {name} ended up blocking the {target}.",
    "collide": "In this scenario the {name} hit the {target}.",
    "on_bed": "In this scenario the {name} landed on the {target}.",
}
_LOWER = {"high": "medium", "medium": "low", "low": "low"}
# Events that call for anchoring the object (actionType "anchor" -> anchor_assumed).
_ANCHOR_EVENTS = {"tip", "fall", "slide"}
_PAST = {"tip": "tipped over", "fall": "fell", "slide": "slid"}
_RANK = {"high": 0, "medium": 1, "low": 2}
_DEFAULT_DISCLAIMER = (
    "Prevention awareness tool — not a professional safety or structural assessment."
)


def source_library() -> dict[str, dict[str, Any]]:
    """Verified source entries by id (from the contract fixtures; see contracts/README)."""
    return {s["id"]: s for s in fixture("earthquake.analysis")["sources"]}


def _module_disclaimer(module_id: str) -> str:
    for module in fixture("modules")["modules"]:
        if module["id"] == module_id:
            return module.get("disclaimer") or _DEFAULT_DISCLAIMER
    return _DEFAULT_DISCLAIMER


def _names(twin: dict[str, Any]) -> dict[str, str]:
    names = {o["id"]: (o.get("displayName") or o.get("label") or o["id"]) for o in twin["objects"]}
    for opening in twin.get("openings", []):
        names[opening["id"]] = opening.get("kind", "exit")
    return names


def _uncertainty(name: str, check: dict[str, Any] | None) -> str:
    text = (
        f"We can't tell from the photo whether the {name} is already anchored or what the "
        "wall is made of."
    )
    if check is not None and check.get("status") == "uncertain":
        text += " The independent check found this result uncertain"
        text += f" ({check['note'].rstrip('.')})." if check.get("note") else "."
    return text


def analyze(twin: dict[str, Any], run: dict[str, Any]) -> dict[str, Any]:
    started = time.perf_counter()
    names = _names(twin)
    library = source_library()
    source_ids = sorted(library)

    def name(object_id: str) -> str:
        return names.get(object_id, object_id).lower()

    # The independent verifier (spec §10) can only lower confidence; its status is copied
    # as is and an "uncertain" finding is said to be uncertain.
    checks = {v["objectId"]: v for v in run.get("verification") or []}

    observations = []
    per_object: dict[str, list[dict[str, Any]]] = {}
    for event in run.get("events", []):
        template = _EVENT_TEXT.get(event["event"])
        if template is None:
            continue
        object_id = event["objectId"]
        observation: dict[str, Any] = {
            "objectId": object_id,
            "text": template.format(name=name(object_id), target=name(event.get("targetId") or "")),
            "basis": "simulation_event",
            "confidence": "medium",
        }
        check = checks.get(object_id)
        if check is not None:
            observation["verification"] = check["status"]
            if check["status"] == "uncertain":
                observation["confidence"] = _LOWER[observation["confidence"]]
                observation["text"] += " An independent check says this result is uncertain"
                observation["text"] += (
                    f": {check['note'].rstrip('.')}." if check.get("note") else "."
                )
        observations.append(observation)
        per_object.setdefault(object_id, []).append(event)

    candidates = []
    for object_id, events in per_object.items():
        kinds = {e["event"] for e in events}
        if not kinds & _ANCHOR_EVENTS:
            continue
        priority = min((e["severity"] for e in events), key=_RANK.__getitem__)
        what = sorted(kinds & _ANCHOR_EVENTS)
        why = f"It {' and '.join(_PAST[k] for k in what)} in the simulated shake"
        blocked = [e.get("targetId") for e in events if e["event"] == "path_obstructed"]
        if blocked:
            why += f" and blocked the {name(blocked[0] or '')}"
        candidates.append(
            (
                _RANK[priority],
                min(e["timeSec"] for e in events),
                {
                    "title": f"Consider anchoring the {name(object_id)} to the wall",
                    "why": why + ".",
                    "actionType": "anchor",
                    "targetObjectId": object_id,
                    "priority": priority,
                    "uncertainty": _uncertainty(name(object_id), checks.get(object_id)),
                    "sourceRefs": source_ids[:1],
                },
            )
        )
    candidates.sort(key=lambda c: (c[0], c[1]))
    recommendations = [
        {"id": f"rec_{i:02d}", **rec}
        for i, (_, _, rec) in enumerate(candidates[:MAX_RECOMMENDATIONS], start=1)
    ]
    if recommendations:
        headline = recommendations[0]["title"].removeprefix("Consider ").capitalize()
    else:
        headline = "Nothing tipped or fell in this scenario"
    used = sorted({ref for rec in recommendations for ref in rec["sourceRefs"]})

    return {
        "apiVersion": API_VERSION,
        "moduleId": run["moduleId"],
        "runId": run["runId"],
        "source": "rule_fallback",
        "headline": headline,
        "observations": observations,
        "recommendations": recommendations,
        "sources": [library[s] for s in used],
        "followUpQuestion": None,
        "disclaimer": _module_disclaimer(run["moduleId"]),
        "modelRun": {
            "provider": "rule-fallback",
            "status": "ok",
            "latencyMs": int((time.perf_counter() - started) * 1000),
        },
    }
