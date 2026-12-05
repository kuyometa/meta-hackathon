"""Agent: SafetyAnalysis for a run (demo fixture or rule fallback until Glimmer, #28)."""

from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends

from app.agent import rules
from app.api.v1.deps import get_store, require_session
from app.contracts import fixture
from app.errors import ApiError
from app.models import AgentAnalyzeRequest
from app.store import SessionStore

router = APIRouter(tags=["agent"])

Store = Annotated[SessionStore, Depends(get_store)]


@router.post("/agent/analyze", operation_id="analyzeRun")
async def analyze_run(body: AgentAnalyzeRequest, store: Store) -> dict[str, Any]:
    require_session(store, body.sessionId)
    run = store.run(body.sessionId, body.runId)
    if run is None:
        raise ApiError(404, "NOT_FOUND", "This run was not found. Run the module again.")
    if run["moduleId"] != body.moduleId:
        raise ApiError(422, "UNPROCESSABLE", "The run belongs to a different module.")

    demo = fixture("earthquake.analysis")
    if run["source"] == "deterministic_demo" and run["runId"] == demo["runId"]:
        return demo
    return rules.analyze(store.twin(body.sessionId) or {"objects": []}, run)
