"""API v1 routers (``contracts/openapi.yaml``)."""

from fastapi import APIRouter

from app.api.v1 import agent, modules, reconstruct, rooms

router = APIRouter()
router.include_router(rooms.router)
router.include_router(reconstruct.router)
router.include_router(modules.router)
router.include_router(agent.router)
