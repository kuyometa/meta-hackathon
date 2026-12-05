"""Whole-room 3D (contract v1.1): start a job, poll it, fetch GLBs."""

from __future__ import annotations

from typing import Annotated, Any, Literal

from fastapi import APIRouter, Path, Request
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.errors import ApiError
from app.models import SESSION_ID

router = APIRouter(tags=["rooms"])

Prompt = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]


class ReconstructRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    apiVersion: Literal["v1"]
    prompts: list[Prompt] | None = Field(default=None, max_length=20)


@router.post("/rooms/{sessionId}/reconstruct", operation_id="reconstructRoom", status_code=202)
async def reconstruct_room(
    request: Request,
    session_id: Annotated[str, Path(alias="sessionId", pattern=SESSION_ID)],
    body: ReconstructRequest,
) -> JSONResponse:
    job = request.app.state.reconstructor.start(session_id, body.prompts)
    return JSONResponse(status_code=202, content=job)


@router.get("/jobs/{jobId}", operation_id="getJob")
async def get_job(
    request: Request,
    job_id: Annotated[str, Path(alias="jobId", pattern=r"^job_[A-Za-z0-9_-]+$")],
) -> dict[str, Any]:
    job = request.app.state.jobs.get(job_id)
    if job is None:
        raise ApiError(404, "NOT_FOUND", "This reconstruction job was not found.")
    return job


@router.get("/assets/{assetId}", operation_id="getAsset", response_class=FileResponse)
async def get_asset(
    request: Request,
    asset_id: Annotated[str, Path(alias="assetId", pattern=r"^ast_[A-Za-z0-9_-]+$")],
) -> FileResponse:
    path = request.app.state.assets.path(asset_id)
    if path is None:
        raise ApiError(404, "NOT_FOUND", "This 3D asset was not found.")
    return FileResponse(path, media_type="model/gltf-binary")
