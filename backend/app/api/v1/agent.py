"""Agent: SafetyAnalysis for a run (spec §7.6, §9).

Order: a recorded Glimmer analysis for exactly this run (``muse_glimmer``, cached) ->
the demo fixture for the demo baseline -> live Glimmer when ``GLIMMER_LIVE`` is on ->
the rule fallback. Nothing here raises because a model is missing or slow.
"""

from __future__ import annotations

import logging
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request
from fastapi.concurrency import run_in_threadpool

from app.agent import rules
from app.agent.runtime import AgentUnavailable, glimmer_analysis
from app.api.v1.deps import get_store, require_session
from app.contracts import fixture
from app.errors import ApiError
from app.models import AgentAnalyzeRequest
from app.store import SessionStore

log = logging.getLogger(__name__)
router = APIRouter(tags=["agent"])

Store = Annotated[SessionStore, Depends(get_store)]


@router.post("/agent/analyze", operation_id="analyzeRun")
async def analyze_run(body: AgentAnalyzeRequest, store: Store, request: Request) -> dict[str, Any]:
    require_session(store, body.sessionId)
    run = store.run(body.sessionId, body.runId)
    if run is None:
        raise ApiError(404, "NOT_FOUND", "This run was not found. Run the module again.")
    if run["moduleId"] != body.moduleId:
        raise ApiError(422, "UNPROCESSABLE", "The run belongs to a different module.")

    twin = store.twin(body.sessionId) or {"objects": []}
    state = request.app.state

    recorded = state.recordings.serve(twin, run)
    if recorded is not None:
        return recorded

    demo = fixture("earthquake.analysis")
    if run["source"] == "deterministic_demo" and run["runId"] == demo["runId"]:
        return demo

    # Glimmer answers earthquake runs only; other modules get the rule fallback (#167).
    if (
        state.glimmer is not None
        and state.settings.glimmer_live
        and run["moduleId"] == "earthquake"
    ):
        try:
            return await run_in_threadpool(
                glimmer_analysis, state.glimmer, twin, run,
                timeout_s=state.settings.glimmer_timeout_s,
            )  # fmt: skip
        except AgentUnavailable as exc:
            log.warning("Glimmer unavailable, using the rule fallback: %s", exc)
    return rules.analyze(twin, run)
