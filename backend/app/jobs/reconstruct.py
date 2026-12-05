"""Whole-room reconstruction: photo → SAM 3 → SAM 3D → twin with meshes (ADR-0003, #34).

Outcomes, always labelled (spec §9):

* **cached**: the same photo + prompts were reconstructed before. Served from the local
  cache with no fal call (cost guard).
* **live**: fal SAM 3 + SAM 3D, then the simulation pipeline (frame mapping, layout fix,
  GLB normalization). The result is cached by image hash.
* **demo**: live 3D is off (``LIVE_3D``/``FAL_KEY`` unset). The demo room from the
  contract fixture.
* **fallback**: fal failed or found nothing. The session's current twin (boxes) is kept.

The photo is dropped from memory when the job ends. Only its hash is kept, as the
cache key.
"""

from __future__ import annotations

import hashlib
import json
import logging
import math
import time
from collections.abc import Callable
from concurrent.futures import Executor
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from app import simulation
from app.adapters.fal_cache import CachingFal
from app.adapters.fal_sam import FalClient, FalError, glb_url, mask_url
from app.assets import AssetStore, asset_url
from app.attributes.categories import size_priors
from app.contracts import fixture
from app.errors import ApiError
from app.jobs import MAX_ACTIVE_JOBS, JobStore, new_job
from app.photos import Photo
from app.store import SessionStore

logger = logging.getLogger("safetwin.reconstruct")

MIN_SCORE = 0.5
MAX_OBJECTS = 30  # every instance of 17 prompts (#106)
DUPLICATE_IOU = 0.7
GENERIC_LABELS = frozenset({"chair"})

FalFactory = Callable[[], FalClient | None]


def _unbatch(value: Any) -> Any:
    """SAM 3D metadata vectors may come with a batch row: ``[[x, y, z]]`` -> ``[x, y, z]``.

    Seen in the live #35 run (the #16 recording was flat). Anything else is passed on
    unchanged, and simulation's own checks reject it.
    """
    if isinstance(value, list) and len(value) == 1 and isinstance(value[0], list):
        return value[0]
    return value


class Reconstructor:
    last_report: dict[str, Any] | None = None  # #78 scale report of the last live run
    last_raw: list[dict[str, Any]] | None = None  # camera-frame translations, last live run
    # User yaw corrections {objectId: degrees} (ADR-0005 §7, the confirm screen's "Rotate
    # 90°", #114), applied before the layout fix so overlaps are resolved with them. Only
    # the offline demo build sets this; the twin cache does not key on it.
    yaw_corrections: dict[str, float] = {}  # noqa: RUF012
    # User placement corrections {objectId: (kind, targetId)}, kind "wall_above" or
    # "on_top". Applied after the metric step (positions are then metres in the room
    # frame, and the layout fix would otherwise snap them back). Demo build only.
    placements: dict[str, tuple[str, str]] = {}  # noqa: RUF012
    # User size corrections {objectId: {axis: metres}} in the object's own frame, applied
    # after the metric step (so they are not rescaled) and before the placements (which
    # read the corrected size). The back face stays put. Demo build only.
    size_corrections: dict[str, dict[str, float]] = {}  # noqa: RUF012
    # User scale correction (a factor on the automatic metric scale), applied right after
    # the metric step and before the size corrections. For a photo where cut-off anchors
    # skew the median (#148: desk and office chair at the image edge). Demo build only.
    scale_correction: float = 1.0
    # The confirm screen's other actions (#148), applied after the scale and before the
    # size corrections: remove a wrong/duplicate object, relabel one, and move one on the
    # floor plan ({objectId: (x, z)} metres in the room frame, applied after the sizes).
    # Demo build only.
    removals: frozenset[str] = frozenset()
    relabels: dict[str, str] = {}  # noqa: RUF012
    moves: dict[str, tuple[float, float]] = {}  # noqa: RUF012

    def __init__(
        self,
        *,
        sessions: SessionStore,
        jobs: JobStore,
        assets: AssetStore,
        cache_dir: Path,
        fal_factory: FalFactory,
        executor: Executor,
        default_prompts: list[str],
    ) -> None:
        self._sessions = sessions
        self._jobs = jobs
        self._assets = assets
        self._cache_dir = cache_dir
        self._fal_factory = fal_factory
        self._executor = executor
        self._default_prompts = default_prompts

    # --- API entry point ----------------------------------------------------------------

    def start(self, session_id: str, prompts: list[str] | None) -> dict[str, Any]:
        session = self._sessions.get(session_id)
        if session is None:
            raise ApiError(404, "NOT_FOUND", "This session was not found. Start a new scan.")
        if session.job_id:
            existing = self._jobs.get(session.job_id)
            if existing and existing["status"] != "failed":
                return existing
        if session.photo is None:
            raise ApiError(
                422,
                "UNPROCESSABLE",
                "No room photo is held for this session. Scan again or use the demo room.",
                fallback_available=True,
            )
        if self._jobs.active_count() >= MAX_ACTIVE_JOBS:
            raise ApiError(
                429,
                "RATE_LIMITED",
                "A 3D reconstruction is already running. Please try again shortly.",
                retryable=True,
                fallback_available=True,
            )
        job = new_job(session_id)
        self._jobs.add(job)
        self._sessions.set_job(session_id, job["jobId"])
        photo = session.photo
        prompts = list(prompts or self._default_prompts)
        self._executor.submit(self._run, job["jobId"], session_id, photo, prompts)
        return self._jobs.get(job["jobId"]) or job

    # --- job body -----------------------------------------------------------------------

    def _run(self, job_id: str, session_id: str, photo: Photo, prompts: list[str]) -> None:
        started = time.perf_counter()
        update = lambda **f: self._jobs.update(job_id, **f)  # noqa: E731
        try:
            update(status="running", stage="detecting", progress=0.05)
            key = cache_key(photo, prompts)
            cached = self._load_cache(key)
            if cached is not None:
                self._finish(job_id, session_id, cached, source="cached", provider="fal-ai/sam-3")
                return
            fal = self._fal_factory()
            pipeline = simulation.perception()
            if fal is None or pipeline is None:
                self._finish_demo(job_id, session_id)
                return
            fal = CachingFal(fal, self._cache_dir / "fal")  # per-call cost guard (#79)
            try:
                twin, warnings = self._live(job_id, session_id, photo, prompts, fal, pipeline)
            except (FalError, NothingFound) as exc:
                self._finish_fallback(job_id, session_id, str(exc), started)
                return
            self._store_cache(key, twin)
            self._store_report(key)
            self._finish(
                job_id,
                session_id,
                twin,
                source="live",
                provider="fal-ai/sam-3",
                warnings=warnings,
                latency_ms=int((time.perf_counter() - started) * 1000),
            )
        except Exception as exc:  # noqa: BLE001 - a job must always end in a state
            logger.error("reconstruction job %s failed: %s", job_id, type(exc).__name__)
            update(
                status="failed",
                stage="failed",
                progress=1.0,
                error={
                    "code": "INTERNAL_ERROR",
                    "message": "The 3D reconstruction failed. Keep the boxes or use the demo.",
                    "retryable": True,
                    "fallbackAvailable": True,
                    "requestId": job_id,
                },
            )
        finally:
            # Contract v1.1: the photo is dropped when the job ends.
            self._sessions.set_photo(session_id, None)

    def _live(
        self,
        job_id: str,
        session_id: str,
        photo: Photo,
        prompts: list[str],
        fal: FalClient,
        pipeline: tuple[Any, Any],
    ) -> tuple[dict[str, Any], list[str]]:
        perception, layout = pipeline
        image_uri = photo.data_uri()

        found_all: list[tuple[dict[str, Any], str]] = []
        for i, prompt in enumerate(prompts):
            response = by_position(fal.detect(image_uri, prompt))
            found = perception.detections_from_fal(response, prompt, min_score=MIN_SCORE)
            fal_masks = response.get("masks") or []
            for det in found:
                url = mask_url(fal_masks, det["maskIndex"])
                if url:
                    found_all.append((det, url))
            self._jobs.update(
                job_id, progress=round(0.05 + 0.35 * (i + 1) / len(prompts), 3),
                objectsTotal=len(found_all),
            )  # fmt: skip
        kept = dedupe(found_all)[:MAX_OBJECTS]
        detections = [det for det, _ in kept]
        masks = [url for _, url in kept]
        if not masks:
            raise NothingFound("No furniture was detected in the photo.")

        self._jobs.update(job_id, stage="reconstructing", progress=0.45)
        # Furniture and openings go to SAM 3D in separate calls, so adding door/window
        # prompts never invalidates (and re-bills) the cached furniture call (#79).
        groups = [
            [i for i, d in enumerate(detections) if not _is_opening(d["label"])],
            [i for i, d in enumerate(detections) if _is_opening(d["label"])],
        ]
        pairs: list[tuple[int, Any, dict[str, Any]]] = []
        for group in (g for g in groups if g):
            out = fal.reconstruct(image_uri, [masks[i] for i in group])
            pairs += _pair(out, group)
        pairs.sort(key=lambda p: (_is_opening(detections[p[0]]["label"]), p[0]))
        count = len(pairs)
        warnings: list[str] = []
        if count < len(detections):
            warnings.append(f"3D meshes were made for {count} of {len(detections)} objects.")
        if not any(not _is_opening(detections[p[0]]["label"]) for p in pairs):
            raise NothingFound("The 3D service returned no objects.")

        self._jobs.update(job_id, stage="placing", progress=0.7)
        glb_bytes, entries, matched = [], [], []
        for i, (obj_index, glb, m) in enumerate(pairs):
            data = fal.download(glb_url(glb) or "")
            glb_bytes.append(data)
            matched.append(detections[obj_index])
            entries.append(
                {
                    "label": detections[obj_index]["label"],
                    "translation": _unbatch(m["translation"]),
                    "scale": _unbatch(m["scale"]),
                    "rotation": _unbatch(m.get("rotation", [0, 0, 0, 1])),
                    "boundsLocal": perception.local_bounds(data),
                }
            )
            self._jobs.update(
                job_id, objectsDone=i + 1, progress=round(0.7 + 0.25 * (i + 1) / count, 3)
            )

        placed = perception.build_twin_objects(entries, detections=matched)
        source = "sam31" if getattr(fal, "detector", None) == "sam31" else "sam3"
        for obj in placed["objects"]:
            obj["source"] = source
        glb_by_id = {o["id"]: glb_bytes[k] for k, o in enumerate(placed["objects"])}
        self.last_raw = [
            {"id": o["id"], "label": e["label"], "translation": e["translation"]}
            for o, e in zip(placed["objects"], entries, strict=True)
        ]
        warnings += placed["warnings"]
        twin = {
            "apiVersion": "v1",
            "sessionId": session_id,
            "room": {
                "name": "Scanned room",
                "dimensionsM": placed["room"]["dimensionsM"],
                "imageRef": None,
                "privacy": {"persistImage": False},
            },
            "objects": placed["objects"],
            "openings": [],
            "provenance": {"pipelineSource": "live", "createdAt": _now()},
        }
        twin, metric_warnings = self._metric(twin, perception, layout)
        warnings += metric_warnings
        for obj in twin["objects"]:
            root = placed["glbRoots"][obj["id"]]
            normalized = perception.normalize_glb(glb_by_id[obj["id"]], **root)
            stats = perception.glb_stats(normalized)
            warnings += [f"{obj['displayName']}: {w}" for w in stats.get("warnings", [])]
            obj["asset"] = {"kind": "sam3d", "url": asset_url(self._assets.put(normalized))}
        return twin, warnings

    def _metric(
        self, twin: dict[str, Any], perception: Any, layout: Any
    ) -> tuple[dict[str, Any], list[str]]:
        """ADR-0005: metric scale, openings and wall mounting (simulation #78).

        An older simulation library without ``make_metric_twin`` gets the plain layout fix
        and the sizes stay in SAM 3D units (as before #79).
        """
        if not hasattr(perception, "make_metric_twin"):
            room = twin["room"]["dimensionsM"]
            fixed = layout.fix_layout(twin["objects"], room)
            self.last_report = None
            return {**twin, "objects": fixed["objects"]}, fixed["warnings"]
        corrected = apply_yaw_corrections(twin, self.yaw_corrections)
        out = perception.make_metric_twin(twin, size_priors())
        report = out["report"]
        self.last_report = report
        session = out["roomSession"]
        for obj in session["objects"]:
            if obj["id"] in corrected:
                obj["dimensionsM"]["source"] = "user_confirmed"
        factor = self.scale_correction
        if factor != 1.0:
            apply_scale_correction(session, factor)
            report["userScaleFactor"] = factor
        apply_removals(session, self.removals)
        apply_relabels(session, self.relabels)
        apply_size_corrections(session, self.size_corrections)
        apply_moves(session, self.moves)
        apply_placements(session, self.placements)
        lines = list(report.get("warnings") or [])
        if report.get("scale") is not None:
            lines.insert(
                0,
                f"Sizes were set to metres from {len(report.get('anchors') or {})} known "
                f"objects (scale {report['scale']:.2f}). Please check them.",
            )
        if factor != 1.0:
            lines.insert(1, f"The whole room was rescaled ×{factor:g} (user correction).")
        for c in report.get("clamped") or []:
            lines.append(
                f"{c['objectId']} {c['axis']} set to a typical {c['toM']:.2f} m "
                f"(scan gave {c['fromM']:.2f} m)."
            )
        return session, lines

    # --- endings ------------------------------------------------------------------------

    def _finish(
        self,
        job_id: str,
        session_id: str,
        twin: dict[str, Any],
        *,
        source: str,
        provider: str,
        warnings: list[str] | None = None,
        latency_ms: int | None = None,
    ) -> None:
        twin = {**twin, "sessionId": session_id}
        twin["provenance"] = {"pipelineSource": source, "createdAt": _now()}
        self._sessions.put_twin(session_id, twin)
        count = len(twin["objects"])
        self._jobs.update(
            job_id,
            status="done",
            stage="done",
            progress=1.0,
            objectsTotal=count,
            objectsDone=count,
            source=source,
            modelRun={
                "provider": provider,
                "status": "cached" if source == "cached" else "ok",
                "latencyMs": latency_ms,
            },
            result=twin,
            warnings=warnings or [],
        )

    def _finish_demo(self, job_id: str, session_id: str) -> None:
        twin = fixture("reconstruction-job.done")["result"]
        twin["sessionId"] = session_id
        twin["provenance"] = {"pipelineSource": "demo", "createdAt": _now()}
        self._sessions.put_twin(session_id, twin)
        count = len(twin["objects"])
        self._jobs.update(
            job_id,
            status="done",
            stage="done",
            progress=1.0,
            objectsTotal=count,
            objectsDone=count,
            source="demo",
            modelRun={"provider": "fixture", "status": "mock", "latencyMs": None},
            result=twin,
            warnings=["Live 3D is switched off; showing the demo room."],
        )

    def _finish_fallback(self, job_id: str, session_id: str, reason: str, started: float) -> None:
        twin = self._sessions.twin(session_id)
        self._jobs.update(
            job_id,
            status="done",
            stage="done",
            progress=1.0,
            source="fallback",
            modelRun={
                "provider": "fal-ai/sam-3",
                "status": "degraded",
                "latencyMs": int((time.perf_counter() - started) * 1000),
            },
            result=twin,
            warnings=[f"3D reconstruction is unavailable ({reason}) Showing boxes instead."],
        )

    # --- cache --------------------------------------------------------------------------

    def _cache_file(self, key: str) -> Path:
        return self._cache_dir / f"{key}.json"

    def _load_cache(self, key: str) -> dict[str, Any] | None:
        path = self._cache_file(key)
        if not path.is_file():
            return None
        try:
            twin = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None
        for obj in twin.get("objects", []):
            url = (obj.get("asset") or {}).get("url") or ""
            if url and self._assets.path(url.rsplit("/", 1)[-1]) is None:
                return None  # a GLB is missing: treat as a miss
        return twin

    def _store_report(self, key: str) -> None:
        """The scale report and raw camera-frame poses next to the twin (hand-off, #79)."""
        side = {"metricReport": self.last_report, "cameraFrame": self.last_raw}
        path = self._cache_dir / f"{key}.report.json"
        path.write_text(json.dumps(side, indent=1), encoding="utf-8")

    def _store_cache(self, key: str, twin: dict[str, Any]) -> None:
        self._cache_dir.mkdir(parents=True, exist_ok=True)
        self._cache_file(key).write_text(json.dumps(twin), encoding="utf-8")


OPENING_LABELS = frozenset({"door", "window"})


def apply_yaw_corrections(twin: dict[str, Any], yaw_deg: dict[str, float]) -> set[str]:
    """Turn the listed objects about the vertical axis (in place). ``dimensionsM`` are in
    the object's own frame, so the turn alone moves the long side. Returns the ids."""
    done = set()
    for obj in twin["objects"]:
        if obj["id"] in yaw_deg:
            rotation = obj["transform"]["rotation"]
            rotation[1] = round(rotation[1] + math.radians(yaw_deg[obj["id"]]), 6)
            done.add(obj["id"])
    return done


# Wall normal → yaw that makes an object face the room (the layout fix's convention).
WALL_YAW = {"-z": 0.0, "+x": -math.pi / 2, "+z": math.pi, "-x": math.pi / 2}


def _nearest_wall(obj: dict[str, Any], room: dict[str, Any]) -> str:
    x, _, z = obj["transform"]["position"]
    half_w, half_l = room["width"] / 2, room["length"] / 2
    gaps = {"-x": x + half_w, "+x": half_w - x, "-z": z + half_l, "+z": half_l - z}
    return min(gaps, key=gaps.__getitem__)


def apply_scale_correction(twin: dict[str, Any], factor: float) -> None:
    """Multiply the whole metric twin by ``factor`` (in place): every position, size and
    height above the floor, the openings' positions and the room's floor plan. The ceiling
    stays (it is the 2.6 m prior, not measured). Relative layout is unchanged, so walls,
    wall items and floor contact stay consistent."""
    if not factor > 0:
        raise ValueError(f"scale correction must be > 0, got {factor}")

    def s(v: float) -> float:
        return round(v * factor, 4)

    for obj in twin["objects"]:
        obj["transform"]["position"] = [s(v) for v in obj["transform"]["position"]]
        dims = obj["dimensionsM"]
        for axis in ("width", "height", "depth"):
            dims[axis] = s(dims[axis])
        attributes = obj.get("attributes") or {}
        if isinstance(attributes.get("heightFromFloorM"), (int, float)):
            attributes["heightFromFloorM"] = s(attributes["heightFromFloorM"])
    for opening in twin.get("openings") or []:
        opening["position"] = [s(v) for v in opening["position"]]
    room = twin["room"]["dimensionsM"]
    room["width"], room["length"] = s(room["width"]), s(room["length"])


def apply_removals(twin: dict[str, Any], ids: frozenset[str] | set[str]) -> None:
    """Remove wrong or duplicate detections (in place; the confirm screen's "Remove")."""
    unknown = set(ids) - {o["id"] for o in twin["objects"]}
    if unknown:
        raise ValueError(f"remove: unknown objects {sorted(unknown)}")
    twin["objects"] = [o for o in twin["objects"] if o["id"] not in ids]


def apply_relabels(twin: dict[str, Any], labels: dict[str, str]) -> None:
    """Set the label the user picked (in place; e.g. a ``chair`` that is an office chair),
    with a matching display name. Sizes stay; the mass prior follows the new label."""
    by_id = {o["id"]: o for o in twin["objects"]}
    for object_id, label in labels.items():
        obj = by_id.get(object_id)
        if obj is None:
            raise ValueError(f"relabel {object_id}: unknown object")
        obj["label"] = label
        obj["displayName"] = label.replace("_", " ").capitalize()


def apply_moves(twin: dict[str, Any], moves: dict[str, tuple[float, float]]) -> None:
    """Put objects where the user dragged them on the floor plan (in place): x and z in
    metres in the room frame; height and turn stay. The object must stay inside the room."""
    by_id = {o["id"]: o for o in twin["objects"]}
    room = twin["room"]["dimensionsM"]
    for object_id, (x, z) in moves.items():
        obj = by_id.get(object_id)
        if obj is None:
            raise ValueError(f"move {object_id}: unknown object")
        if abs(x) > room["width"] / 2 or abs(z) > room["length"] / 2:
            raise ValueError(f"move {object_id}: ({x}, {z}) is outside the room")
        y = obj["transform"]["position"][1]
        obj["transform"]["position"] = [round(float(x), 4), y, round(float(z), 4)]


def apply_size_corrections(twin: dict[str, Any], sizes: dict[str, dict[str, float]]) -> set[str]:
    """Set the listed sizes in metres (in place; the user says "it is shallower"). A new
    depth keeps the back face where it was, so a unit against the wall stays there; width
    and height stay centred and floor-based. Returns the ids."""
    done = set()
    for obj in twin["objects"]:
        new = sizes.get(obj["id"])
        if not new:
            continue
        dims = obj["dimensionsM"]
        unknown = set(new) - {"width", "height", "depth"}
        if unknown:
            raise ValueError(f"size {obj['id']}: unknown axis {sorted(unknown)}")
        if "depth" in new:
            shift = (new["depth"] - dims["depth"]) / 2  # along the object's +z (its front)
            yaw = obj["transform"]["rotation"][1]
            x, y, z = obj["transform"]["position"]
            obj["transform"]["position"] = [
                round(x + shift * math.sin(yaw), 4),
                y,
                round(z + shift * math.cos(yaw), 4),
            ]
        for axis, metres in new.items():
            dims[axis] = round(float(metres), 4)
        dims["source"] = "user_confirmed"
        done.add(obj["id"])
    return done


def apply_placements(twin: dict[str, Any], placements: dict[str, tuple[str, str]]) -> list[str]:
    """User placement corrections (in place; ADR-0005 §7: the user places, never measures).

    * ``wall_above``: onto the wall the target stands against, centred above it, keeping
      the scanned height; ``mount: wall`` (welded in physics).
    * ``on_top``: centred on the target's top, long side along the target's long side;
      ``attributes.supportedBy`` = target, a free body (it can fall in the shake).
    """
    by_id = {o["id"]: o for o in twin["objects"]}
    room = twin["room"]["dimensionsM"]
    notes = []
    for object_id, (kind, target_id) in placements.items():
        obj, target = by_id.get(object_id), by_id.get(target_id)
        if obj is None or target is None:
            raise ValueError(f"placement {object_id} -> {target_id}: unknown object")
        tx, ty, tz = target["transform"]["position"]
        attributes = obj.setdefault("attributes", {})
        transform = obj["transform"]
        if kind == "wall_above":
            wall = _nearest_wall(target, room)
            y = transform["position"][1]
            inset = obj["dimensionsM"]["depth"] / 2
            half_w, half_l = room["width"] / 2, room["length"] / 2
            x, z = {
                "-z": (tx, -half_l + inset), "+z": (tx, half_l - inset),
                "-x": (-half_w + inset, tz), "+x": (half_w - inset, tz),
            }[wall]  # fmt: skip
            transform["position"] = [round(x, 4), y, round(z, 4)]
            transform["rotation"] = [0.0, WALL_YAW[wall], 0.0]
            attributes.update(mount="wall", wall=wall, heightFromFloorM=y)
            notes.append(f"{object_id} placed on wall {wall} above {target_id}")
        elif kind == "on_top":
            top = round(ty + target["dimensionsM"]["height"], 4)
            dims, tdims = obj["dimensionsM"], target["dimensionsM"]
            along_x = tdims["width"] >= tdims["depth"]  # the target's long side (yaw 0)
            yaw = target["transform"]["rotation"][1]
            if (dims["width"] >= dims["depth"]) != along_x:
                yaw += math.pi / 2
            transform["position"] = [tx, top, tz]
            transform["rotation"] = [0.0, round(yaw, 6), 0.0]
            attributes.update(mount="on_object", supportedBy=target_id, heightFromFloorM=top)
            notes.append(f"{object_id} placed on top of {target_id}")
        else:
            raise ValueError(f"unknown placement kind {kind!r}")
        obj["dimensionsM"]["source"] = "user_confirmed"
    return notes


def by_position(response: dict[str, Any]) -> dict[str, Any]:
    """``masks[k]``, ``scores[k]`` and ``boxes[k]`` describe one instance, and so does
    ``metadata[k]``, but its ``index`` is not ``k`` (SAM 3.1 multi-mask answers number
    them in reverse; the old single-mask answers said ``index: 1`` for the only mask).
    Pair by position: renumber ``index`` to the list position (#106)."""
    metadata = response.get("metadata")
    if not isinstance(metadata, list):
        return response
    return {**response, "metadata": [{**m, "index": k} for k, m in enumerate(metadata)]}


def _iou(a: dict[str, float] | None, b: dict[str, float] | None) -> float:
    if not a or not b:
        return 0.0
    x0, y0 = max(a["x"], b["x"]), max(a["y"], b["y"])
    x1 = min(a["x"] + a["width"], b["x"] + b["width"])
    y1 = min(a["y"] + a["height"], b["y"] + b["height"])
    inter = max(0.0, x1 - x0) * max(0.0, y1 - y0)
    union = a["width"] * a["height"] + b["width"] * b["height"] - inter
    return inter / union if union > 0 else 0.0


def dedupe(found: list[tuple[dict[str, Any], str]]) -> list[tuple[dict[str, Any], str]]:
    """One detection per instance (#106): boxes overlapping by IoU > 0.7, across labels,
    are the same object seen under two prompts (e.g. ``chair`` / ``armchair``). The
    higher score keeps its mask, but a generic label (``chair``) takes the more specific
    one it absorbed (``office chair``), so the size and mass priors fit. The order of the
    survivors is kept, so object ids stay stable."""
    ranked = sorted(range(len(found)), key=lambda i: -(found[i][0].get("confidence") or 0.0))
    keep: list[int] = []
    label: dict[int, str] = {}
    for i in ranked:
        det = found[i][0]
        twin = next(
            (j for j in keep if _iou(det.get("bbox2d"), found[j][0].get("bbox2d")) > DUPLICATE_IOU),
            None,
        )
        if twin is None:
            keep.append(i)
        elif label.get(twin, found[twin][0]["label"]) in GENERIC_LABELS and (
            det["label"] not in GENERIC_LABELS
        ):
            label[twin] = det["label"]
    return [
        ({**found[i][0], "label": label[i]} if i in label else found[i][0], found[i][1])
        for i in sorted(keep)
    ]


def _is_opening(label: str) -> bool:
    return label.strip().lower() in OPENING_LABELS


def _pair(out: dict[str, Any], group: list[int]) -> list[tuple[int, Any, dict[str, Any]]]:
    """SAM 3D output -> ``(detection index, glb, metadata)``.

    ``metadata[k]`` describes ``individual_glbs[k]``; ``object_index`` names the mask in
    the list we sent (``group``). Pair by index, never by sorted position.
    """
    glbs = out.get("individual_glbs") or []
    metadata = out.get("metadata") or []
    if not glbs and len(metadata) == 1 and out.get("model_glb"):
        # One mask in, one object out: fal returns only the combined model (#79, live).
        glbs = [out["model_glb"]]
    pairs: list[tuple[int, Any, dict[str, Any]]] = []
    seen: set[int] = set()
    for pos, m in enumerate(metadata):
        local = int(m.get("object_index", pos))
        if pos < len(glbs) and 0 <= local < len(group) and local not in seen:
            seen.add(local)
            pairs.append((group[local], glbs[pos], m))
    return pairs


class NothingFound(Exception):
    pass


def cache_key(photo: Photo, prompts: list[str]) -> str:
    """Image hash + prompt list: the same photo never calls fal twice."""
    return hashlib.sha256(f"{photo.sha256}|{'|'.join(prompts)}".encode()).hexdigest()


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
