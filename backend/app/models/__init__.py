"""Pydantic request models mirroring ``contracts/schemas/`` (the schemas stay the source)."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

SESSION_ID = r"^sess_[A-Za-z0-9_-]+$"
OBJECT_ID = r"^obj_[A-Za-z0-9_-]+$"
RUN_ID = r"^run_[A-Za-z0-9_-]+$"
MODULE_ID = r"^[a-z][a-z0-9_]*$"


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class TwinObject(BaseModel):
    """``object.schema.json``: only the id is checked here; the engine checks the rest."""

    model_config = ConfigDict(extra="allow")
    id: str = Field(pattern=OBJECT_ID)


class RoomSession(_Strict):
    """``room-session.schema.json`` (``PUT /rooms/{sessionId}``)."""

    apiVersion: Literal["v1"]
    sessionId: str = Field(pattern=SESSION_ID)
    room: dict[str, Any]
    objects: list[TwinObject] = Field(max_length=200)
    openings: list[dict[str, Any]] = Field(max_length=50)
    provenance: dict[str, Any]


class ModuleRunRequest(_Strict):
    """``module-run-request.schema.json``."""

    apiVersion: Literal["v1"]
    sessionId: str = Field(pattern=SESSION_ID)
    profile: dict[str, Any]
    scenario: dict[str, Any] | None = None
    interventions: list[dict[str, Any]] = Field(max_length=50)


class AgentAnalyzeRequest(_Strict):
    """``agent-analyze-request.schema.json``."""

    apiVersion: Literal["v1"]
    sessionId: str = Field(pattern=SESSION_ID)
    moduleId: str = Field(pattern=MODULE_ID)
    runId: str = Field(pattern=RUN_ID)
    profile: dict[str, Any]
