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
    """Verified source entries by id (from the contract fixtures; see contracts/README):
    the earthquake analysis' sources plus ``sources.json`` (e.g. CPSC Anchor It!, #167)."""
    library = {s["id"]: s for s in fixture("earthquake.analysis")["sources"]}
    try:
        extra = fixture("sources")["sources"]
    except FileNotFoundError:
        extra = []
    return {**library, **{s["id"]: s for s in extra}}


# The source each module's rule advice cites (the first library entry otherwise).
_MODULE_SOURCE = {
    "earthquake": "src_afad_home_preparedness",
    "child_safety": "src_cpsc_anchor_it",
    "accessibility": "src_access_board_ada",
}


def _source_for(module_id: str, library: dict[str, dict[str, Any]]) -> list[str]:
    wanted = _MODULE_SOURCE.get(module_id)
    return [wanted] if wanted in library else sorted(library)[:1]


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


def _uncertainty(names: str, check: dict[str, Any] | None, many: bool = False) -> str:
    """``names`` is the phrase with its article ("the bookshelf", "both stanchions")."""
    text = (
        f"We can't tell from the photo whether {names} {'are' if many else 'is'} already "
        "anchored or what the wall is made of."
    )
    if check is not None and check.get("status") == "uncertain":
        text += " The independent check found this result uncertain"
        text += f" ({check['note'].rstrip('.')})." if check.get("note") else "."
    return text


# Child Safety (#167): one recommendation per rule, built from the run's findings.
_FINDING_ADVICE = {
    "tall_furniture_unanchored": (
        "anchor", "Consider anchoring {names} to the wall",
        "{It_is} tall and not anchored, so a child pulling on {pronoun} or climbing {pronoun} "
        "can tip {pronoun}.",
    ),
    "object_on_tall_furniture": (
        "move_object", "Move {names} down to a low, stable place",
        "{It_sits} on top of tall furniture and can fall if a child pulls on {pronoun}.",
    ),
    "climbable_near_window": (
        "move_object", "Move {names} away from the window",
        "A child can climb on {pronoun} to reach the window.",
    ),
    # Accessibility (#177).
    "door_approach_space": (
        "move_object", "Make room in front of the door: move {names} back",
        "There is not enough clear floor in front of the door for a wheelchair to come in "
        "and turn.",
    ),
    "target_approach_blocked": (
        "move_object", "Move {names} so a wheelchair can pull up to the desk",
        "{Pronoun} the space along the desk.",
    ),
    "out_of_seated_reach": (
        "move_object", "Keep things you use daily on shelves below about 1.2 m",
        "Shelves on {names} above about 1.2 m are out of reach from a wheelchair.",
    ),
}  # fmt: skip
_HEADLINE_NONE = {
    "child_safety": "No child safety findings in this room check",
    "accessibility": "No accessibility findings in this room check",
}
_ACCESS_UNCERTAINTY = (
    "Sizes and positions are estimates from the photo; legs, knee space and door swing are "
    "not modelled."
)
_MOVE_UNCERTAINTY = (
    "Positions come from the photo and are estimates; the window position is taken from "
    "the curtain."
)


def _plain(text: str) -> str:
    """No em dashes in texts the user reads (#167)."""
    return text.replace(" — ", ": ").replace("—", ", ")


_COUNT = {2: "two", 3: "three", 4: "four", 5: "five", 6: "six", 7: "seven", 8: "eight"}


def _plural(name: str) -> str:
    """Plural of a lower-case object name: "potted plant" -> "potted plants" (last word)."""
    head, _, last = name.rpartition(" ")
    if last.endswith(("s", "x", "z", "ch", "sh")):
        last += "es"
    elif last.endswith("y") and last[-2:-1] not in "aeiou":
        last = last[:-1] + "ies"
    elif last.endswith("f"):
        last = last[:-1] + "ves"
    else:
        last += "s"
    return f"{head} {last}" if head else last


def _group(name: str, count: int) -> str:
    """ "the bookshelf", "both potted plants", "the three stanchions"."""
    if count == 1:
        return f"the {name}"
    if count == 2:
        return f"both {_plural(name)}"
    return f"the {_COUNT.get(count, str(count))} {_plural(name)}"


def _and(items: list[str]) -> str:
    """Names with their articles, repeats grouped, first-seen order (#198):
    ["phone booth", "potted plant", "potted plant"] -> "the phone booth and both potted plants".
    """
    counts: dict[str, int] = {}
    for item in items:
        counts[item] = counts.get(item, 0) + 1
    parts = [_group(name, n) for name, n in counts.items()]
    return parts[0] if len(parts) == 1 else f"{', '.join(parts[:-1])} and {parts[-1]}"


def _finding_part(
    run: dict[str, Any], name: Any, source_ids: list[str]
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Observations and recommendations from rule findings (no simulation)."""
    observations = [
        {
            "objectId": f["objectId"],
            "text": _plain(f.get("detail") or f"The {name(f['objectId'])} needs a check."),
            "basis": "rule_finding",
            "confidence": "medium",
        }
        for f in run.get("findings", [])
    ]
    by_rule: dict[str, list[dict[str, Any]]] = {}
    for f in run.get("findings", []):
        if f["rule"] in _FINDING_ADVICE:
            by_rule.setdefault(f["rule"], []).append(f)
    candidates = []
    for order, (rule, (action, title, why)) in enumerate(_FINDING_ADVICE.items()):
        found = by_rule.get(rule)
        if not found:
            continue
        objects = [name(f["objectId"]) for f in found]
        priority = min((f["severity"] for f in found), key=_RANK.__getitem__)
        many = len(objects) > 1
        if action == "anchor":
            uncertainty = _uncertainty(_and(objects), None, many)
        elif run["moduleId"] == "accessibility":
            uncertainty = _ACCESS_UNCERTAINTY
        else:
            uncertainty = _MOVE_UNCERTAINTY
        rec = {
            "title": title.format(names=_and(objects)),
            "why": why.format(
                names=_and(objects),
                pronoun="them" if many else "it",
                Pronoun="They fill" if many else "It fills",
                It_is="They are" if many else "It is",
                It_sits="They sit" if many else "It sits",
            ),
            "actionType": action,
            "targetObjectId": found[0]["objectId"],
            "priority": priority,
            "uncertainty": uncertainty,
            "sourceRefs": source_ids[:1],
        }
        candidates.append((_RANK[priority], order, rec))
    candidates.sort(key=lambda c: (c[0], c[1]))
    return observations, [rec for _, _, rec in candidates]


def analyze(twin: dict[str, Any], run: dict[str, Any]) -> dict[str, Any]:
    if run["moduleId"] != "earthquake":
        return _analyze_findings(twin, run)
    started = time.perf_counter()
    names = _names(twin)
    library = source_library()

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

    # One recommendation per name (#198): two stanchions that tip are "both stanchions".
    by_name: dict[str, list[str]] = {}
    for object_id, events in per_object.items():
        if {e["event"] for e in events} & _ANCHOR_EVENTS:
            by_name.setdefault(name(object_id), []).append(object_id)
    candidates = []
    for label, ids in by_name.items():
        events = [e for i in ids for e in per_object[i]]
        kinds = {e["event"] for e in events}
        priority = min((e["severity"] for e in events), key=_RANK.__getitem__)
        what = sorted(kinds & _ANCHOR_EVENTS)
        many = len(ids) > 1
        did = " and ".join(_PAST[k] for k in what)
        why = f"{'They' if many else 'It'} {did} in the simulated shake"
        blocked = [e.get("targetId") for e in events if e["event"] == "path_obstructed"]
        if blocked:
            why += f" and blocked the {name(blocked[0] or '')}"
        # The first object's verifier note stands for the group (the most severe one first).
        lead = min(ids, key=lambda i: min(_RANK[e["severity"]] for e in per_object[i]))
        candidates.append(
            (
                _RANK[priority],
                min(e["timeSec"] for e in events),
                {
                    "title": f"Consider anchoring {_group(label, len(ids))} to the wall",
                    "why": why + ".",
                    "actionType": "anchor",
                    "targetObjectId": lead,
                    "priority": priority,
                    "uncertainty": _uncertainty(_group(label, len(ids)), checks.get(lead), many),
                    "sourceRefs": _source_for("earthquake", library),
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


def _analyze_findings(twin: dict[str, Any], run: dict[str, Any]) -> dict[str, Any]:
    """A rule-check module (Child Safety, #167): advice from its findings, labelled
    ``rule_fallback``. Nothing was simulated, so nothing is said to have happened."""
    started = time.perf_counter()
    names = _names(twin)
    library = source_library()

    def name(object_id: str) -> str:
        return names.get(object_id, object_id).lower()

    observations, recs = _finding_part(run, name, _source_for(run["moduleId"], library))
    recommendations = [
        {"id": f"rec_{i:02d}", **rec} for i, rec in enumerate(recs[:MAX_RECOMMENDATIONS], start=1)
    ]
    if recommendations:
        headline = recommendations[0]["title"].replace("Consider anchoring", "Anchor")
    else:
        headline = _HEADLINE_NONE.get(run["moduleId"], "No findings in this room check")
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
        "disclaimer": _plain(_module_disclaimer(run["moduleId"])),
        "modelRun": {
            "provider": "rule-fallback",
            "status": "ok",
            "latencyMs": int((time.perf_counter() - started) * 1000),
        },
    }
