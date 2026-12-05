"""Strict shape of Glimmer's attribute output (spec §8 guardrails).

Anything outside these bounds is rejected per object; that object then uses the category
fallback. The model can only fill values; it cannot add objects, fields or instructions.
"""

from __future__ import annotations

import json
import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator

MAX_DIMENSION_M = 4.0
MIN_DIMENSION_M = 0.02
MAX_MASS_KG = 400.0
# Densest plausible furniture (solid stone or metal) over its bounding box.
MAX_DENSITY_KG_M3 = 3000.0


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Dimensions(_Strict):
    width: float = Field(ge=MIN_DIMENSION_M, le=MAX_DIMENSION_M)
    height: float = Field(ge=MIN_DIMENSION_M, le=MAX_DIMENSION_M)
    depth: float = Field(ge=MIN_DIMENSION_M, le=MAX_DIMENSION_M)


class ObjectEstimate(_Strict):
    id: str = Field(pattern=r"^obj_[A-Za-z0-9_-]+$")
    type: str = Field(min_length=1, max_length=40, pattern=r"^[A-Za-z0-9 _-]+$")
    dimensionsM: Dimensions
    confidence: float = Field(ge=0.0, le=1.0)
    material: str = Field(min_length=1, max_length=40, pattern=r"^[A-Za-z0-9 _-]+$")
    massKg: float = Field(gt=0.0, le=MAX_MASS_KG)
    massUncertainty: float = Field(ge=0.0, le=1.0)
    # Shown to the user: words, numbers and plain punctuation only (no markup or braces).
    contents: str = Field(min_length=1, max_length=80, pattern=r"^[\w ,.;:%'()/+-]+$")
    anchored: Literal["yes", "no", "unknown"]

    @model_validator(mode="after")
    def _plausible_density(self) -> ObjectEstimate:
        d = self.dimensionsM
        if self.massKg > MAX_DENSITY_KG_M3 * d.width * d.height * d.depth:
            raise ValueError("massKg is implausible for these dimensions")
        return self


class AttributeOutput(_Strict):
    objects: list[dict[str, object]]


_FENCE = re.compile(r"^```(?:json)?\s*|\s*```$", re.IGNORECASE)


def parse_output(raw: str | dict[str, object]) -> list[dict[str, object]]:
    """Top-level shape only; raises ``ValueError`` when it is not ``{"objects": [...]}``."""
    if isinstance(raw, str):
        try:
            raw = json.loads(_FENCE.sub("", raw.strip()))
        except json.JSONDecodeError as exc:
            raise ValueError(f"output is not JSON: {exc.msg}") from exc
    try:
        return AttributeOutput.model_validate(raw).objects
    except ValidationError as exc:
        raise ValueError(_brief(exc)) from exc


def validate_object(item: dict[str, object]) -> ObjectEstimate:
    try:
        return ObjectEstimate.model_validate(item)
    except ValidationError as exc:
        raise ValueError(_brief(exc)) from exc


def _brief(exc: ValidationError) -> str:
    """Field paths and reasons only; never echoes the model's values back."""
    parts = [f"{'.'.join(str(p) for p in e['loc']) or 'output'}: {e['msg']}" for e in exc.errors()]
    return "; ".join(parts[:5])
