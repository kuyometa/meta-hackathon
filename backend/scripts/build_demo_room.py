"""Build the demo room offline from several photos (ADR-0006, #106).

    cd backend
    .venv/Scripts/python scripts/build_demo_room.py --photos <dir> --data-dir <dir> --dry-run
    .venv/Scripts/python scripts/build_demo_room.py --photos <dir> --data-dir <dir> --yes

Per photo: SAM 3.1 detection for every prompt (every instance, de-duplicated) → SAM 3D →
``make_metric_twin`` → a per-view twin. All fal calls go through the per-call cache under
``--data-dir``, so a re-run (after a simulation fix) costs nothing. ``merge_views`` (#105)
joins the views when the simulation library has it.

Privacy: the photos are read from ``--photos`` only. They are never copied, logged or
written anywhere; only their file names and SHA-256 appear in the report. ``--data-dir``
must be outside the repository. ``FAL_KEY`` comes from ``backend/.env`` and is never printed.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
import time
from pathlib import Path
from typing import Any

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))

PROMPTS = [
    "bookshelf", "bed", "desk", "office chair", "wooden chair", "chair", "armchair", "rug",
    "air conditioner", "picture frame", "curtain", "skateboard", "wardrobe",
    "vacuum cleaner", "ironing board", "door", "window",
]  # fmt: skip
API = "/api/v1"


class Counting:
    """Wraps the real client (or a fake) and counts what reaches fal: the paid calls."""

    def __init__(self, inner: Any) -> None:
        self._inner = inner
        self.detector = getattr(inner, "detector", None)
        self.detect_version = getattr(inner, "detect_version", None)
        self.detect_calls = 0
        self.reconstruct_calls = 0
        self.reconstruct_masks = 0

    max_calls: int | None = None  # --max-calls: refuse beyond this many paid calls

    def _spend(self) -> None:
        done = self.detect_calls + self.reconstruct_calls
        if self.max_calls is not None and done >= self.max_calls:
            raise RuntimeError("REFUSED: --max-calls reached")

    def detect(self, image_uri: str, prompt: str) -> dict[str, Any]:
        self._spend()
        self.detect_calls += 1
        return self._inner.detect(image_uri, prompt)

    def reconstruct(self, image_uri: str, mask_urls: list[str]) -> dict[str, Any]:
        self._spend()
        self.reconstruct_calls += 1
        self.reconstruct_masks += len(mask_urls)
        return self._inner.reconstruct(image_uri, mask_urls)

    def download(self, url: str, **kwargs: Any) -> bytes:
        return self._inner.download(url, **kwargs)


class CacheOnly:
    """--replay: rebuild from the per-call cache; any call that would reach fal is refused."""

    detector = "sam31"

    def __init__(self, version: str) -> None:
        self.detect_version = version

    def detect(self, image_uri: str, prompt: str) -> dict[str, Any]:
        raise RuntimeError(f"REFUSED: a SAM 3.1 call for {prompt!r} is not in the cache")

    def reconstruct(self, image_uri: str, mask_urls: list[str]) -> dict[str, Any]:
        raise RuntimeError("REFUSED: a SAM 3D call is not in the cache")

    def download(self, url: str, **kwargs: Any) -> bytes:
        raise RuntimeError("REFUSED: a file download is not in the cache")


class DryFal:
    """--dry-run: no key, no network. One instance per prompt, a small box mesh."""

    detector = "sam31"
    detect_version = "dry-run"

    def detect(self, image_uri: str, prompt: str) -> dict[str, Any]:
        k = (sum(map(ord, prompt)) % 9) / 10
        return {
            "metadata": [{"index": 0, "score": 0.9, "box": [0.05 + k, 0.5, 0.08, 0.2]}],
            "masks": [{"url": f"https://dry.invalid/{prompt}.png"}],
        }

    def reconstruct(self, image_uri: str, mask_urls: list[str]) -> dict[str, Any]:
        return {
            "individual_glbs": [{"url": f"{u}.glb"} for u in mask_urls],
            "metadata": [
                {
                    "object_index": i,
                    "translation": [0.3 * i - 1.0, 0.0, 2.0],
                    "scale": [0.6, 0.6, 0.6],
                    "rotation": [0, 0, 0, 1],
                }
                for i in range(len(mask_urls))
            ],
        }

    def download(self, url: str, **kwargs: Any) -> bytes:
        from app import simulation

        perception, _ = simulation.perception()
        gltf = {
            "asset": {"version": "2.0"}, "scene": 0, "scenes": [{"nodes": [0]}],
            "nodes": [{"mesh": 0}], "meshes": [{"primitives": [{"attributes": {"POSITION": 0}}]}],
            "accessors": [{"componentType": 5126, "count": 8, "type": "VEC3",
                           "min": [-0.5, -0.5, -0.5], "max": [0.5, 0.5, 0.5]}],
        }  # fmt: skip
        return perception.write_glb(gltf)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--photos", required=True, help="folder with the view photos (*.jpg)")
    ap.add_argument("--data-dir", required=True, help="output + fal cache, outside the repo")
    ap.add_argument("--dry-run", action="store_true", help="fake fal: no key, no cost")
    ap.add_argument("--yes", action="store_true", help="confirm the paid run")
    ap.add_argument("--replay", action="store_true", help="rebuild from the cache only, $0")
    ap.add_argument(
        "--extra", action="append", default=[], metavar="VIEW=p1,p2",
        help="more prompts for one view (e.g. view-c-corner=closet,sliding wardrobe)",
    )  # fmt: skip
    ap.add_argument(
        "--rotate", action="append", default=[], metavar="VIEW:OBJ=DEG",
        help="user correction: turn one object, e.g. view-b-desk:obj_02=90",
    )  # fmt: skip
    ap.add_argument(
        "--place", action="append", default=[], metavar="VIEW:OBJ=KIND:TARGET",
        help="user correction: wall_above / on_top, e.g. view-b-desk:obj_10=on_top:obj_01",
    )  # fmt: skip
    ap.add_argument(
        "--size", action="append", default=[], metavar="VIEW:OBJ=AXIS:METRES",
        help="user correction: one size, e.g. view-b-desk:obj_01=depth:0.35",
    )  # fmt: skip
    ap.add_argument(
        "--scale", action="append", default=[], metavar="VIEW=FACTOR",
        help="user correction: rescale one view's whole room, e.g. view-d-bed=0.85",
    )  # fmt: skip
    ap.add_argument(
        "--move", action="append", default=[], metavar="VIEW:OBJ=X,Z",
        help="user correction: put one object at x,z metres, e.g. view-d-bed:obj_05=-0.3,-1.0",
    )  # fmt: skip
    ap.add_argument(
        "--label", action="append", default=[], metavar="VIEW:OBJ=LABEL",
        help="user correction: relabel one object, e.g. view-d-bed:obj_06=office_chair",
    )  # fmt: skip
    ap.add_argument(
        "--drop", action="append", default=[], metavar="VIEW:OBJ",
        help="user correction: remove a wrong or duplicate object, e.g. view-d-bed:obj_08",
    )  # fmt: skip
    ap.add_argument("--max-calls", type=int, help="refuse beyond this many fal model calls")
    args = ap.parse_args()

    data_dir = Path(args.data_dir).resolve()
    if data_dir.is_relative_to(BACKEND.parent.resolve()):
        print("STOP: --data-dir must be outside the repository")
        return 2
    photos = sorted(Path(args.photos).glob("*.jp*g"))
    if not photos:
        print("STOP: no photos found")
        return 2
    if not (args.dry_run or args.replay or args.yes):
        print("STOP: add --yes to make the paid run (or --dry-run)")
        return 2

    from fastapi.testclient import TestClient

    from app.adapters.fal_sam import FalClient
    from app.config import Settings
    from app.main import create_app

    run_dir = data_dir / ("dry-run" if args.dry_run else "build")
    settings = Settings(
        live_3d=True,
        data_dir=run_dir,
        reconstruct_prompts=PROMPTS,
        sam_detector="sam31",
        fal_timeout_s=1200.0,
    )
    # Every view is rebuilt (free: the per-call cache answers), so each view's report
    # sidecar is the one its own job just wrote.
    for twin in (run_dir / "cache").glob("*.json"):  # twins and reports, not fal/
        twin.unlink()
    if args.replay:
        version = FalClient("unused", detector="sam31").detect_version
        counter = Counting(CacheOnly(version))
    elif args.dry_run:
        counter = Counting(DryFal())
    else:
        if not settings.fal_enabled or settings.fal_key is None:
            print("STOP: FAL_KEY is not configured")
            return 2
        real = FalClient(settings.fal_key.get_secret_value(), timeout_s=1200.0, detector="sam31")
        counter = Counting(real)
    counter.max_calls = args.max_calls
    extra = {k: v.split(",") for k, v in (e.split("=", 1) for e in args.extra)}

    report: dict[str, Any] = {"prompts": PROMPTS, "views": []}
    for photo in photos:
        data = photo.read_bytes()
        view = photo.stem
        before = (counter.detect_calls, counter.reconstruct_calls, counter.reconstruct_masks)
        started = time.monotonic()
        prompts = [*PROMPTS[:-2], *extra.get(view, []), *PROMPTS[-2:]]  # openings last
        view_settings = settings.model_copy(update={"reconstruct_prompts": prompts})
        client = TestClient(create_app(view_settings, fal_factory=lambda: counter))
        yaw = {}
        for spec in args.rotate:
            where, deg = spec.split("=", 1)
            rview, obj_id = where.split(":", 1)
            if rview == view:
                yaw[obj_id] = float(deg)
        client.app.state.reconstructor.yaw_corrections = yaw
        place = {}
        for spec in args.place:
            where, what = spec.split("=", 1)
            pview, obj_id = where.split(":", 1)
            if pview == view:
                kind, target = what.split(":", 1)
                place[obj_id] = (kind, target)
        client.app.state.reconstructor.placements = place
        size: dict[str, dict[str, float]] = {}
        for spec in args.size:
            where, what = spec.split("=", 1)
            sview, obj_id = where.split(":", 1)
            if sview == view:
                axis, metres = what.split(":", 1)
                size.setdefault(obj_id, {})[axis] = float(metres)
        client.app.state.reconstructor.size_corrections = size
        scale = dict(spec.split("=", 1) for spec in args.scale).get(view)
        client.app.state.reconstructor.scale_correction = float(scale) if scale else 1.0
        moves: dict[str, tuple[float, float]] = {}
        for spec in args.move:
            where, what = spec.split("=", 1)
            mview, obj_id = where.split(":", 1)
            if mview == view:
                x, z = (float(v) for v in what.split(","))
                moves[obj_id] = (x, z)
        client.app.state.reconstructor.moves = moves
        relabels = {}
        for spec in args.label:
            where, label = spec.split("=", 1)
            lview, obj_id = where.split(":", 1)
            if lview == view:
                relabels[obj_id] = label
        client.app.state.reconstructor.relabels = relabels
        drops = frozenset(d.split(":", 1)[1] for d in args.drop if d.split(":", 1)[0] == view)
        client.app.state.reconstructor.removals = drops
        mime = "image/png" if data[:4] == b"\x89PNG" else "image/jpeg"
        r = client.post(f"{API}/rooms/analyze", files={"image": (f"{view}.jpg", data, mime)})
        r.raise_for_status()
        sid = r.json()["sessionId"]
        r = client.post(f"{API}/rooms/{sid}/reconstruct", json={"apiVersion": "v1"})
        r.raise_for_status()
        job_id = r.json()["jobId"]
        while (job := client.get(f"{API}/jobs/{job_id}").json())["status"] not in (
            "done",
            "failed",
        ):
            time.sleep(2)
        entry: dict[str, Any] = {
            "view": view,
            "photoSha256": hashlib.sha256(data).hexdigest(),
            "status": job["status"],
            "source": job.get("source"),
            "seconds": round(time.monotonic() - started, 1),
            "falCalls": {
                "sam31": counter.detect_calls - before[0],
                "sam3d": counter.reconstruct_calls - before[1],
                "sam3dObjects": counter.reconstruct_masks - before[2],
            },
            "warnings": job.get("warnings"),
        }
        print(f"{view}: {job['status']} source={job.get('source')} calls={entry['falCalls']}")
        if job["status"] == "done":
            twin = client.get(f"{API}/rooms/{sid}").json()
            out = data_dir / "views" / view
            (out / "glb").mkdir(parents=True, exist_ok=True)
            (out / "room-session.json").write_text(json.dumps(twin, indent=2), encoding="utf-8")
            for obj in twin["objects"]:
                url = (obj.get("asset") or {}).get("url")
                if url:
                    (out / "glb" / f"{obj['id']}.glb").write_bytes(client.get(url).content)
            entry["objects"] = [
                {
                    "id": o["id"],
                    "label": o["label"],
                    "score": o.get("confidence"),
                    "sizeM": [round(o["dimensionsM"][k], 2) for k in ("width", "height", "depth")],
                    "mount": (o.get("attributes") or {}).get("mount"),
                }
                for o in twin["objects"]
            ]
            entry["manualCorrections"] = [
                *(
                    [{"scale": float(scale), "note": f"whole room rescaled ×{scale}"}]
                    if scale
                    else []
                ),
                *({"objectId": k, "removed": True, "note": f"{k} removed"} for k in sorted(drops)),
                *(
                    {"objectId": k, "label": v, "note": f"{k} relabelled {v}"}
                    for k, v in relabels.items()
                ),
                *(
                    {"objectId": k, "positionXZ": list(v), "note": f"{k} moved to {v}"}
                    for k, v in moves.items()
                ),
                *(
                    {"objectId": k, "yawDeg": v, "note": f"{k} rotated {v:g}° (confirm screen)"}
                    for k, v in yaw.items()
                ),
                *(
                    {"objectId": k, "sizeM": v, "note": f"{k} size {v} (confirm screen)"}
                    for k, v in size.items()
                ),
                *(
                    {"objectId": k, "placement": kind, "target": t, "note": f"{k} {kind} {t}"}
                    for k, (kind, t) in place.items()
                ),
            ]
            entry["openings"] = twin.get("openings")
            entry["room"] = twin["room"]["dimensionsM"]
            sidecars = sorted(
                (run_dir / "cache").glob("*.report.json"), key=lambda p: p.stat().st_mtime
            )
            if sidecars:
                side = json.loads(sidecars[-1].read_text("utf-8"))
                (out / "metric-report.json").write_text(
                    json.dumps(side, indent=1), encoding="utf-8"
                )
                metric = side.get("metricReport") or {}
                entry["scale"] = metric.get("scale")
                entry["anchors"] = len(metric.get("anchors") or {})
        report["views"].append(entry)

    report["falCallsTotal"] = {
        "sam31": counter.detect_calls,
        "sam3d": counter.reconstruct_calls,
        "sam3dObjects": counter.reconstruct_masks,
    }
    (data_dir / "report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print("total fal calls:", report["falCallsTotal"], "->", data_dir / "report.json")
    return 0 if all(v["status"] == "done" for v in report["views"]) else 1


if __name__ == "__main__":
    sys.exit(main())
