"""Glimmer attribute estimation with a per-object category fallback (spec §8, ADR-0004 §5).

``estimate()`` fills ``dimensionsM``, ``physics`` (mass, uncertainty, contents, anchoring)
and ``attributes.material`` on each object, in the spec §7.1 shape. Glimmer is reached
only through the :class:`AttributeModel` interface (the adapter is #28's); with no model,
on timeout, error or invalid output, the object gets the category fallback. Values the
user already confirmed are never overwritten.

Every object says where its values came from in ``attributes.estimateSource``
(``glimmer`` | ``fallback``), and the ``glimmer-attributes`` model run says ``ok`` (all
from Glimmer), ``degraded`` (Glimmer was asked, some or all fell back) or ``mock`` (no
model, fallback only).
"""

from __future__ import annotations

import copy
import logging
import time
from dataclasses import dataclass, field
from typing import Any, Literal, Protocol

from app.attributes.categories import prior_for
from app.attributes.prompt import build_prompt, repair_prompt
from app.attributes.schema import ObjectEstimate, parse_output, validate_object

log = logging.getLogger(__name__)

PROVIDER = "glimmer-attributes"
DEFAULT_TIMEOUT_S = 20.0  # spec §9: 15-25 s
USER_CONFIRMED = "user_confirmed"
ESTIMATED = "glimmer_estimate"
RECONSTRUCTED = "model_estimate"  # SAM 3D sizes, metric since ADR-0005
MASS_RATIO_LIMITS = (0.25, 4.0)

Status = Literal["ok", "degraded", "mock"]


class AttributeModel(Protocol):
    """What the estimator needs from the Glimmer adapter (#28).

    ``complete`` returns the model's raw reply (JSON text or an already parsed dict) and
    raises on transport errors or when ``timeout_s`` is exceeded.
    """

    def complete(self, prompt: str, *, image: str | None, timeout_s: float) -> str | dict: ...


@dataclass
class AttributeEstimate:
    objects: list[dict[str, Any]]
    model_run: dict[str, Any]
    warnings: list[str] = field(default_factory=list)


def estimate(
    objects: list[dict[str, Any]],
    image: str | None = None,
    *,
    model: AttributeModel | None = None,
    timeout_s: float = DEFAULT_TIMEOUT_S,
) -> AttributeEstimate:
    """Estimate attributes for ``objects`` (copies; the input is not changed).

    ``image`` is the room photo as a ``data:`` URI; it is passed to the model only and
    never stored.
    """
    started = time.perf_counter()
    result = [copy.deepcopy(o) for o in objects]
    warnings: list[str] = []
    estimates: dict[str, ObjectEstimate] = {}
    status: Status = "mock"

    if model is not None and result:
        estimates, problem = _ask_model(model, result, image, timeout_s)
        status = "ok" if len(estimates) == len(result) and not problem else "degraded"
        if status == "degraded":
            fell_back = len(result) - len(estimates)
            warnings.append(
                f"Glimmer estimates were unavailable for {fell_back} of {len(result)} "
                "objects; typical sizes are shown instead. Please check them."
            )
            log.warning("glimmer-attributes degraded: %s", problem or "missing objects")

    unknown: list[str] = []
    for obj in result:
        est = estimates.get(obj["id"])
        if est is not None:
            _apply_model(obj, est)
        elif not _apply_fallback(obj):
            unknown.append(obj.get("displayName") or obj.get("label") or obj["id"])
    if unknown:
        warnings.append(
            "No typical size is known for: " + ", ".join(unknown) + ". Please enter it."
        )

    run = {
        "provider": PROVIDER,
        "status": status,
        "latencyMs": round((time.perf_counter() - started) * 1000),
    }
    return AttributeEstimate(objects=result, model_run=run, warnings=warnings)


def _ask_model(
    model: AttributeModel,
    objects: list[dict[str, Any]],
    image: str | None,
    timeout_s: float,
) -> tuple[dict[str, ObjectEstimate], str | None]:
    """Valid estimates by id, and the last problem (None when everything was valid).

    One repair attempt (spec §8): objects still missing after it fall back.
    """
    ids = {o["id"] for o in objects}
    prompt = build_prompt(objects)
    found: dict[str, ObjectEstimate] = {}
    problem: str | None = None
    deadline = time.monotonic() + timeout_s

    for attempt in range(2):
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            return found, "timeout"
        ask = prompt if attempt == 0 else repair_prompt(prompt, problem or "")
        try:
            raw = model.complete(ask, image=image, timeout_s=remaining)
        except Exception as exc:  # noqa: BLE001 - any adapter failure means fallback
            return found, f"model call failed ({_reason(exc)})"
        try:
            items = parse_output(raw)
        except ValueError as exc:
            problem = str(exc)
            continue
        errors: list[str] = []
        for item in items:
            item_id = item.get("id")
            if item_id not in ids:
                errors.append(f"unexpected id {str(item_id)[:40]!r}")
                continue
            if item_id in found:  # first valid answer wins (also across the repair)
                continue
            try:
                found[item_id] = validate_object(item)
            except ValueError as exc:
                errors.append(f"{item_id}: {exc}")
        missing = sorted(ids - found.keys())
        if missing:
            errors.append("missing ids " + ", ".join(missing))
        if not errors:
            return found, None
        problem = "; ".join(errors)
    return found, problem


def _reason(exc: Exception) -> str:
    """The exception type, plus its message when it is one of ours (safe to log).

    Adapter errors (e.g. ``GlimmerError``) are written to carry no user data, and their
    message says why ("cut off at max_tokens", "timed out"); third-party messages may
    carry URLs or payloads, so only their type is kept.
    """
    name = type(exc).__name__
    if type(exc).__module__.startswith("app.") and str(exc):
        return f"{name}: {str(exc)[:120]}"
    return name


def _replaceable(section: dict[str, Any] | None, key: str, *, origin: str) -> bool:
    """Whether an estimate may write this section.

    ``user_confirmed`` and ``demo`` values are never replaced, and neither are
    reconstruction sizes (``model_estimate``): since ADR-0005 they are metric (#79).
    Glimmer may replace earlier estimates. The category fallback only fills gaps and
    replaces earlier estimates of its own kind.
    """
    if not section:
        return True
    current = section.get(key)
    if current in (USER_CONFIRMED, "demo", RECONSTRUCTED):
        return False
    if origin == "glimmer":
        return True
    return current in (None, ESTIMATED)


def _apply_model(obj: dict[str, Any], est: ObjectEstimate) -> None:
    d = est.dimensionsM
    _fill(
        obj,
        dims=(d.width, d.height, d.depth),
        confidence=round(est.confidence, 3),
        material=est.material,
        mass=est.massKg,
        uncertainty=est.massUncertainty,
        contents=est.contents,
        anchored=est.anchored,
        origin="glimmer",
    )
    obj.setdefault("attributes", {})["estimatedType"] = est.type


def _apply_fallback(obj: dict[str, Any]) -> bool:
    prior, known = prior_for(obj.get("label") or "")
    _fill(
        obj,
        dims=(prior.width, prior.height, prior.depth),
        confidence=prior.confidence,
        material=prior.material,
        mass=prior.mass_kg,
        uncertainty=prior.mass_uncertainty,
        contents=prior.contents,
        anchored="unknown",
        origin="fallback",
    )
    return known


def _mass_for_kept_size(
    kept: dict[str, Any] | None, dims: tuple[float, float, float], mass: float
) -> float:
    """Scale an estimated mass to a kept reconstruction size (ADR-0005: masses follow the
    metric sizes). ``mass`` was estimated for ``dims``; the ratio of volumes is limited to
    ``MASS_RATIO_LIMITS`` so one odd axis cannot make a 1 kg or 1 t bookshelf."""
    if not kept or kept.get("source") != RECONSTRUCTED:
        return mass
    try:
        volume = float(kept["width"]) * float(kept["height"]) * float(kept["depth"])
    except (KeyError, TypeError, ValueError):
        return mass
    estimated = dims[0] * dims[1] * dims[2]
    if volume <= 0 or estimated <= 0:
        return mass
    low, high = MASS_RATIO_LIMITS
    return round(mass * min(max(volume / estimated, low), high), 1)


def _fill(
    obj: dict[str, Any],
    *,
    dims: tuple[float, float, float],
    confidence: float,
    material: str,
    mass: float,
    uncertainty: float,
    contents: str,
    anchored: str,
    origin: str,
) -> None:
    if _replaceable(obj.get("dimensionsM"), "source", origin=origin):
        width, height, depth = dims
        obj["dimensionsM"] = {
            "width": width,
            "height": height,
            "depth": depth,
            "source": ESTIMATED,
            "confidence": confidence,
        }

    mass = _mass_for_kept_size(obj.get("dimensionsM"), dims, mass)
    physics = obj.get("physics") or {}
    has_mass = physics.get("massKg") is not None
    if _replaceable(physics, "massSource", origin=origin) and (
        origin == "glimmer" or not has_mass or physics.get("massSource") == ESTIMATED
    ):
        physics.update(
            massKg=mass, massSource=ESTIMATED, massUncertainty=uncertainty, contents=contents
        )
    # Visible anchoring is only an estimate; a user answer ("yes"/"no") is kept.
    if physics.get("anchored") in (None, "unknown"):
        physics["anchored"] = anchored
    obj["physics"] = physics

    attributes = obj.get("attributes") or {}
    # A material from an earlier estimate is replaced, so estimateSource stays true for
    # it; one given without an estimate (user, demo) is kept.
    previous = attributes.get("material")
    if previous in (None, "unknown") or "estimateSource" in attributes:
        attributes["material"] = material
    attributes["estimateSource"] = origin
    obj["attributes"] = attributes
