"""Environment-based configuration.

Every model setting is optional: a missing value means that model runs in fallback mode
(demo fixture or rule-based), never a startup crash. Keys are held as ``SecretStr`` so they
are not printed in reprs or logs.
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

DEFAULT_CORS_ORIGINS = [
    "http://localhost:8081",  # Expo dev server / Expo web
    "http://127.0.0.1:8081",
    "http://localhost:19006",  # legacy Expo web port
]
# Expo web served from a LAN address (phone or laptop on the same Wi-Fi / hotspot).
DEFAULT_CORS_ORIGIN_REGEX = (
    r"^https?://(localhost|127\.0\.0\.1|10(\.\d{1,3}){3}|192\.168(\.\d{1,3}){2}"
    r"|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2})(:\d+)?$"
)

# One SAM 3 call per prompt (the label is the prompt). Same phrases as the #16 test run,
# plus common furniture for the earthquake module.
DEFAULT_RECONSTRUCT_PROMPTS = [
    "sofa",
    "coffee table",
    "television",
    "tv cabinet",
    "shelf",
    "bookshelf",
    "dresser",
    "wardrobe",
    "chair",
    "potted plant",
    "curtain",
    # Bedroom demo room (#35).
    "bed",
    "desk",
    "office chair",
    "armchair",
    "rug",
    "air conditioner",
    "picture frame",
    # Openings (ADR-0005, #79): last, so furniture ids and the furniture SAM 3D call
    # stay the same when they are added.
    "door",
    "window",
]
DEFAULT_DATA_DIR = Path(__file__).resolve().parents[1] / ".data"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env", env_file_encoding="utf-8", extra="ignore", case_sensitive=False
    )

    # Muse Glimmer, self-hosted on Computer 1 (ADR-0002). Unset -> rule-based fallback.
    glimmer_base_url: str | None = None
    glimmer_model: str | None = None
    # Live calls are off by default: at ~3.7 tok/s (#13) a full analysis takes minutes.
    # Recorded analyses (GLIMMER_RECORDINGS_DIR, default DATA_DIR/glimmer) are served as
    # cached; everything else gets the rule fallback.
    glimmer_live: bool = False
    glimmer_timeout_s: float = 20.0
    glimmer_record_timeout_s: float = 600.0
    glimmer_max_tokens: int = 1500
    glimmer_recordings_dir: Path | None = None
    # Another room for "Use the demo room" (SAFETWIN_DEMO_ROOM_DIR): a folder outside the
    # repo with room-session.json and glb/<objectId>.glb. Unset -> demo-v3. Its runs are
    # computed live (and then cached); demo-v3's recordings never apply to it.
    safetwin_demo_room_dir: Path | None = None
    # Meta Model API key (SAM 3.1, #16). Unset -> demo fixture.
    model_api_key: SecretStr | None = None
    # SAM 3D key. Unset -> cached / demo assets.
    sam3d_api_key: SecretStr | None = None
    model_provider: str | None = None

    # fal.ai (SAM 3 + SAM 3D, ADR-0003). Live 3D runs only when LIVE_3D=true AND FAL_KEY
    # is set (Computer 1). Otherwise reconstruction uses the cache or the demo room.
    fal_key: SecretStr | None = None
    live_3d: bool = False
    fal_timeout_s: float = 300.0
    reconstruct_prompts: list[str] = DEFAULT_RECONSTRUCT_PROMPTS
    # Local GLB store and the reconstruction cache (never committed).
    data_dir: Path = DEFAULT_DATA_DIR

    # The 20:00 fallback rule (ADR-0004): physics_mujoco | physics_shake. Unset -> the
    # module's own engine. An unavailable engine falls back to physics_shake, labelled.
    safetwin_engine: Literal["physics_mujoco", "physics_shake"] | None = None
    # Detection model (ADR-0006, #106): SAM 3.1 by default, SAM 3 as the fallback.
    sam_detector: Literal["sam31", "sam3"] = "sam31"
    # CoACD time budget per mesh for physics_mujoco (simulation #116). None = the library
    # default (20 s, for live requests); offline demo builds use 180 s.
    coacd_budget_s: float | None = None

    cors_origins: list[str] = DEFAULT_CORS_ORIGINS
    cors_origin_regex: str | None = DEFAULT_CORS_ORIGIN_REGEX

    @property
    def glimmer_enabled(self) -> bool:
        return bool(self.glimmer_base_url and self.glimmer_model)

    @property
    def recordings_dir(self) -> Path:
        return self.glimmer_recordings_dir or self.data_dir / "glimmer"

    @property
    def sam_enabled(self) -> bool:
        return _has_secret(self.model_api_key)

    @property
    def sam3d_enabled(self) -> bool:
        return _has_secret(self.sam3d_api_key)

    @property
    def fal_enabled(self) -> bool:
        return self.live_3d and _has_secret(self.fal_key)


def _has_secret(value: SecretStr | None) -> bool:
    return value is not None and bool(value.get_secret_value().strip())


@lru_cache
def get_settings() -> Settings:
    return Settings()
