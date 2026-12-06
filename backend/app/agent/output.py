"""What Glimmer may write in a ``SafetyAnalysis`` and the checks on it (spec §8).

The model writes the headline, observations, recommendations and follow-up question.
The server fills everything else (ids, source entries, disclaimer, model run), so the
model cannot invent sources, runs or modules. On top of the shape, every reply is checked
against the run it describes: object ids, actions, source ids and verifier status.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError

Level = Literal["high", "medium", "low"]
ActionType = Literal[
    "anchor", "move_object", "lower_heavy_items", "keep_exit_clear", "cover_socket",
    "guard_edge", "remove_trip_hazard", "learn_source",
]  # fmt: skip
_TEXT = r"^[^<>{}`]*$"  # shown to the user: no markup, braces or code
MAX_RECOMMENDATIONS = 3  # one analysis must fit a ~10-minute window at ~3.7 tok/s
MAX_OBSERVATIONS = 6
_SHORT = 160


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Observation(_Strict):
    objectId: str | None = Field(pattern=r"^obj_[A-Za-z0-9_-]+$")
    text: str = Field(min_length=1, max_length=_SHORT, pattern=_TEXT)
    basis: Literal["simulation_event", "rule_finding", "user_confirmed"]
    confidence: Level


class Recommendation(_Strict):
    title: str = Field(min_length=1, max_length=90, pattern=_TEXT)
    why: str = Field(min_length=1, max_length=_SHORT, pattern=_TEXT)
    actionType: ActionType
    targetObjectId: str | None = Field(pattern=r"^obj_[A-Za-z0-9_-]+$")
    priority: Level
    uncertainty: str = Field(min_length=1, max_length=_SHORT, pattern=_TEXT)
    sourceRefs: list[str] = Field(min_length=1, max_length=2)


class AgentOutput(_Strict):
    headline: str = Field(min_length=1, max_length=90, pattern=_TEXT)
    observations: list[Observation] = Field(max_length=MAX_OBSERVATIONS)
    recommendations: list[Recommendation] = Field(max_length=MAX_RECOMMENDATIONS)
    followUpQuestion: str | None = Field(default=None, max_length=160, pattern=_TEXT)


def output_schema(ctx: RunContext | None = None) -> dict[str, Any]:
    """JSON Schema for ``response_format`` (llama.cpp turns it into a grammar).

    With a run context, ids and actions become ``enum``s of exactly the allowed values
    (#28): the server's grammar cannot express our ``pattern``s, so without the enums
    Glimmer could answer e.g. ``targetObjectId: "door_01"`` and fail validation twice.
    ``parse`` still applies every check.
    """
    schema = AgentOutput.model_json_schema()
    if ctx is None:
        return schema
    defs = schema["$defs"]
    ids = sorted(ctx.object_ids)
    one_of_ids = {"anyOf": [{"type": "string", "enum": ids}, {"type": "null"}]} if ids else None
    if one_of_ids:
        defs["Observation"]["properties"]["objectId"] = {**one_of_ids, "title": "Objectid"}
        defs["Recommendation"]["properties"]["targetObjectId"] = {
            **one_of_ids,
            "title": "Targetobjectid",
        }
    allowed = [a for a in defs["Recommendation"]["properties"]["actionType"]["enum"]
               if a in ctx.actions]  # fmt: skip
    if allowed:
        defs["Recommendation"]["properties"]["actionType"]["enum"] = allowed
    if ctx.source_ids:
        defs["Recommendation"]["properties"]["sourceRefs"]["items"] = {
            "type": "string",
            "enum": sorted(ctx.source_ids),
        }
    return schema


@dataclass(frozen=True)
class RunContext:
    object_ids: frozenset[str]
    event_object_ids: frozenset[str]
    actions: frozenset[str]
    source_ids: frozenset[str]
    verification: dict[str, str]
    # Object and opening ids -> the name the user sees ("obj_01" -> "bookshelf").
    names: dict[str, str] = field(default_factory=dict)


_ID = re.compile(r"\b(?:(the|The) )?((?:obj|door|window|opening)_[A-Za-z0-9-]+)\b")


def name_ids(text: str, names: dict[str, str]) -> str:
    """Raw ids in a text the user reads become names: "obj_01 tips" -> "The bookshelf tips".

    An id with no known name is left as is (the guardrails already rejected unknown
    object ids in the structured fields).
    """

    def swap(m: re.Match[str]) -> str:
        name = names.get(m.group(2))
        if name is None:
            return m.group(0)
        at_start = m.start() == 0 or text[: m.start()].rstrip().endswith((".", "!", "?"))
        article = m.group(1) or ("The" if at_start else "the")
        return f"{article} {name}"

    return _ID.sub(swap, text)


_FENCE = re.compile(r"^```(?:json)?\s*|\s*```$", re.IGNORECASE)


def parse(raw: str, ctx: RunContext) -> AgentOutput:
    """Shape + guardrails; raises ``ValueError`` with a short, value-free reason."""
    try:
        data = json.loads(_FENCE.sub("", raw.strip()))
    except json.JSONDecodeError as exc:
        raise ValueError(f"reply is not JSON ({exc.msg})") from exc
    try:
        out = AgentOutput.model_validate(data)
    except ValidationError as exc:
        reasons = [
            f"{'.'.join(str(p) for p in e['loc']) or 'reply'}: {e['msg']}" for e in exc.errors()
        ]
        raise ValueError("; ".join(reasons[:5])) from exc

    problems: list[str] = []
    for i, obs in enumerate(out.observations):
        if obs.objectId is not None and obs.objectId not in ctx.object_ids:
            problems.append(f"observations.{i}.objectId is not in the room")
        if obs.basis == "simulation_event" and obs.objectId not in ctx.event_object_ids:
            problems.append(f"observations.{i} claims a simulation event that did not happen")
    for i, rec in enumerate(out.recommendations):
        if rec.actionType not in ctx.actions:
            problems.append(f"recommendations.{i}.actionType is not allowed for this module")
        if rec.targetObjectId is not None and rec.targetObjectId not in ctx.object_ids:
            problems.append(f"recommendations.{i}.targetObjectId is not in the room")
        unknown = [s for s in rec.sourceRefs if s not in ctx.source_ids]
        if unknown:
            problems.append(f"recommendations.{i}.sourceRefs uses ids outside the library")
    if problems:
        raise ValueError("; ".join(problems[:5]))
    return out


def to_payload(out: AgentOutput, ctx: RunContext) -> dict[str, Any]:
    """The model's part of a ``SafetyAnalysis``, with the verifier status copied in.

    An observation about an object the verifier marked ``uncertain`` is capped at ``low``
    confidence: the agent can never upgrade the verifier (spec §8, §10).
    """
    observations = []
    for obs in out.observations:
        item = obs.model_dump()
        item["text"] = name_ids(item["text"], ctx.names)
        status = ctx.verification.get(obs.objectId or "")
        if status is not None:
            item["verification"] = status
            if status == "uncertain":
                item["confidence"] = "low"
        observations.append(item)
    recommendations = []
    for i, rec in enumerate(out.recommendations, start=1):
        item = {"id": f"rec_{i:02d}", **rec.model_dump()}
        for key in ("title", "why", "uncertainty"):
            item[key] = name_ids(item[key], ctx.names)
        recommendations.append(item)
    return {
        "headline": name_ids(out.headline, ctx.names),
        "observations": observations,
        "recommendations": recommendations,
        "followUpQuestion": out.followUpQuestion and name_ids(out.followUpQuestion, ctx.names),
    }
