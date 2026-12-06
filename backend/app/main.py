"""SafeTwin AI backend: FastAPI application for API v1.

Run locally (reachable by a phone on the same Wi-Fi):
    uvicorn app.main:app --host 0.0.0.0 --port 8000
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from concurrent.futures import Executor

from fastapi import APIRouter, FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware

from app import runs
from app.adapters.fal_sam import FalClient
from app.adapters.glimmer import GlimmerAttributeModel, GlimmerClient
from app.agent.recordings import RecordingStore
from app.api.v1 import router as v1_router
from app.assets import AssetStore
from app.attributes import AttributeModel
from app.config import Settings, get_settings
from app.contracts import (
    BETA_MODULES,
    DEMO_ROOM_DIR,
    DEMO_SESSION_ID,
    SCANNED_ROOM,
    beta_runs,
    demo_runs,
    fixture,
    local_demo_room,
    scanned_glbs,
)
from app.errors import REQUEST_ID_HEADER, install_error_handlers, request_id_of
from app.jobs import JobStore, default_executor
from app.jobs.reconstruct import FalFactory, Reconstructor
from app.poses import PoseStore
from app.runs import RunCache
from app.store import SessionStore

API_VERSION = "v1"
API_PREFIX = f"/api/{API_VERSION}"

system_router = APIRouter(tags=["system"])


@system_router.get("/health", operation_id="getHealth", summary="Liveness check")
async def health() -> dict[str, str]:
    return {"status": "ok", "apiVersion": API_VERSION}


def create_app(
    settings: Settings | None = None,
    *,
    fal_factory: FalFactory | None = None,
    executor: Executor | None = None,
    glimmer: GlimmerClient | None = None,
    attribute_model: AttributeModel | None = None,
) -> FastAPI:
    settings = settings or get_settings()
    app = FastAPI(
        title="SafeTwin AI API",
        version="1.0.0",
        docs_url=f"{API_PREFIX}/docs",
        openapi_url=f"{API_PREFIX}/openapi.json",
        redoc_url=None,
    )
    app.state.settings = settings
    # Muse Glimmer (#28): recordings are always served; live calls only with GLIMMER_LIVE.
    app.state.recordings = RecordingStore(settings.recordings_dir, [DEMO_ROOM_DIR / "agent"])
    app.state.glimmer = (
        glimmer
        if glimmer is not None
        else GlimmerClient(
            settings.glimmer_base_url or "",
            settings.glimmer_model or "",
            max_tokens=settings.glimmer_max_tokens,
        )
        if settings.glimmer_enabled
        else None
    )
    # Glimmer attribute estimates (#56): live only with GLIMMER_LIVE (minutes per call at
    # #13's speed); otherwise every estimate comes from the labelled category fallback.
    if attribute_model is None and app.state.glimmer is not None and settings.glimmer_live:
        attribute_model = GlimmerAttributeModel(app.state.glimmer)
    app.state.attribute_model = attribute_model

    @app.middleware("http")
    async def add_request_id(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        request_id = request_id_of(request)
        response = await call_next(request)
        response.headers[REQUEST_ID_HEADER] = request_id
        return response

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_origin_regex=settings.cors_origin_regex,
        allow_methods=["GET", "POST", "PUT", "OPTIONS"],
        allow_headers=["*"],
        expose_headers=[REQUEST_ID_HEADER],
    )
    install_error_handlers(app)
    app.include_router(system_router, prefix=API_PREFIX)
    app.include_router(v1_router, prefix=API_PREFIX)

    # In-memory sessions, seeded with the demo room under its fixture id (sess_demo_01).
    app.state.store = SessionStore()
    app.state.store.put_twin(DEMO_SESSION_ID, fixture("demo-room"))
    # Same twin + request -> same result (seeded engines): served as source cached_run.
    app.state.run_cache = RunCache()
    _seed_scanned_runs(app.state.run_cache)
    # poses.v2 keyframes of MuJoCo runs (#89): local store, library cache, fixtures.
    app.state.poses = PoseStore(settings.data_dir / "poses")

    # Whole-room 3D (ADR-0003): jobs, the local GLB store and the fal adapter.
    app.state.jobs = JobStore()
    app.state.assets = AssetStore(settings.data_dir / "assets")
    # The scanned demo room's meshes (#80). Asset ids are content hashes, so they match
    # the asset urls in scanned-room/room.json.
    for glb in scanned_glbs():
        app.state.assets.put(glb)
    # Another demo room from outside the repo (SAFETWIN_DEMO_ROOM_DIR), e.g. a new photo.
    app.state.local_demo_room, local_glbs = local_demo_room(settings.safetwin_demo_room_dir)
    for glb in local_glbs:
        app.state.assets.put(glb)
    app.state.reconstructor = Reconstructor(
        sessions=app.state.store,
        jobs=app.state.jobs,
        assets=app.state.assets,
        cache_dir=settings.data_dir / "cache",
        fal_factory=fal_factory or _fal_factory(settings),
        executor=executor or default_executor(),
        default_prompts=settings.reconstruct_prompts,
    )
    return app


def _seed_scanned_runs(cache: RunCache) -> None:
    """The demo room's pre-computed runs (demo-v3 at every slider level, #154), served as
    ``cached_run``.

    Keyed exactly as a live run would be: the demo twin (sessionId and provenance are not
    part of the key), the run's own request (each level; baseline, anchor-bookshelf, fixed)
    and ``physics_mujoco``, the engine that made them. ``/compare`` builds its result from
    these runs, so both comparisons are cached too. Any other request runs the engine.
    Another engine setting never gets them: a "Try this fix" comparison must not mix a
    MuJoCo baseline with a live run on another engine.
    """
    try:
        twin = fixture(SCANNED_ROOM)
        pairs = [(fixture(req), fixture(res)) for req, res in demo_runs()]
    except FileNotFoundError:
        return
    for request, result in pairs:
        runs.seed(cache, "earthquake", twin, request, result, [result["engine"]])
    # Rule-check modules (Child Safety #167, Accessibility #177): results keyed like a
    # live run of a module that runs its default engine (engine None). The API drops
    # null fields from the request (scenario: null), so the key does too.
    for module_id in BETA_MODULES:
        for req, res in beta_runs(module_id):
            request = {k: v for k, v in fixture(req).items() if v is not None}
            runs.seed(cache, module_id, twin, request, fixture(res), [None])


def _fal_factory(settings: Settings) -> FalFactory:
    def factory() -> FalClient | None:
        if not settings.fal_enabled or settings.fal_key is None:
            return None
        return FalClient(
            settings.fal_key.get_secret_value(),
            timeout_s=settings.fal_timeout_s,
            detector=settings.sam_detector,
        )

    return factory


app = create_app()
