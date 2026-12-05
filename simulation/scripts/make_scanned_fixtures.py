"""Regenerate the scanned demo room's engine fixtures (issue #96).

Inputs (all in the repo):

* ``contracts/fixtures/scanned-room/room.json``: the twin (#80);
* ``contracts/fixtures/demo35/glb/obj_XX.glb``: its SAM 3D meshes (byte-identical, #80);
* ``contracts/fixtures/earthquake.run-request.json`` (physics_shake, moderate) and
  ``earthquake.run-request.mujoco.json`` (physics_mujoco, 0.5 g).

Outputs:

* ``contracts/fixtures/scanned-room/earthquake.compare.shake.json``
* ``contracts/fixtures/scanned-room/earthquake.run.mujoco.json``
* ``contracts/fixtures/scanned-room/earthquake.compare.mujoco.json``
* ``contracts/scene/fixtures/scanned-room/earthquake.poses.json`` (baseline)
* ``contracts/scene/fixtures/scanned-room/earthquake.anchored.poses.json``

Every run is ``safetwin_sim.api.run_module`` output. Fixture values: ``source`` is
``cached_run`` (they are served as stored runs). ``runId`` is the engine's own
deterministic id. The comparison wraps two runs exactly like the backend's
``POST /modules/{id}/compare`` (``backend/app/runs.py``: ``diff`` and ``assumptions``,
mirrored here because simulation does not import the backend).

The compare intervention is ``anchor_assumed`` on the bookshelf ``obj_01`` (#96).

Usage (from ``simulation/``)::

    .venv/bin/python scripts/make_scanned_fixtures.py            # write the files
    .venv/bin/python scripts/make_scanned_fixtures.py --check    # compare, write nothing

CoACD runs with the offline budget (``OFFLINE_BUDGET_S``, 180 s per mesh) so no mesh
falls back to a box on a slower machine. Hulls are cached outside the repo
(``--cache-dir``, default: the system temp directory), so the first run takes about 25 s
and later runs about 2 s.
"""

from __future__ import annotations

import argparse
import copy
import json
import sys
import tempfile
from pathlib import Path
from typing import Any, Dict, List, Mapping, Tuple

SIM_DIR = Path(__file__).resolve().parents[1]
REPO = SIM_DIR.parent
sys.path.insert(0, str(SIM_DIR))

from safetwin_sim import api  # noqa: E402
from safetwin_sim.perception.glb import local_bounds  # noqa: E402
from safetwin_sim.physics_prep.collision import OFFLINE_BUDGET_S  # noqa: E402

FIXTURES = REPO / "contracts" / "fixtures"
ROOM_DIR = FIXTURES / "scanned-room"
GLB_DIR = FIXTURES / "demo35" / "glb"
POSES_DIR = REPO / "contracts" / "scene" / "fixtures" / "scanned-room"

ANCHORED_OBJECT = "obj_01"
FIXTURE_SOURCE = "cached_run"
SAME = "Same module, scenario, seed, engine, profile and room scale; only interventions differ."


def load(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def dump(doc: Any) -> str:
    return json.dumps(doc, indent=2, ensure_ascii=False) + "\n"


def meshes(room: Mapping[str, Any]) -> Dict[str, bytes]:
    return {
        str(o["id"]): (GLB_DIR / f"{o['id']}.glb").read_bytes()
        for o in room["objects"]
        if (GLB_DIR / f"{o['id']}.glb").is_file()
    }


# --- Comparison (mirrors backend/app/runs.py) ----------------------------------------------


def _event_key(e: Mapping[str, Any]) -> Tuple[str, str, Any]:
    return (e["objectId"], e["event"], e.get("targetId"))


def _finding_key(f: Mapping[str, Any]) -> Tuple[str, str]:
    return (f["objectId"], f["rule"])


def diff(before: Mapping[str, Any], after: Mapping[str, Any]) -> Dict[str, Any]:
    def only_in(a, b, key):
        keys = {key(x) for x in b}
        return [x for x in a if key(x) not in keys]

    out: Dict[str, Any] = {
        "removedEvents": only_in(before["events"], after["events"], _event_key),
        "addedEvents": only_in(after["events"], before["events"], _event_key),
        "removedFindings": only_in(before["findings"], after["findings"], _finding_key),
        "addedFindings": only_in(after["findings"], before["findings"], _finding_key),
        "blockedRoutesBefore": before["summary"]["blockedRoutes"],
        "blockedRoutesAfter": after["summary"]["blockedRoutes"],
    }
    if before.get("verification") or after.get("verification"):
        old = {v["objectId"]: v["status"] for v in before.get("verification") or []}
        new = {v["objectId"]: v["status"] for v in after.get("verification") or []}
        out["verificationChanges"] = [
            {
                "objectId": oid,
                "before": old.get(oid, "not_checked"),
                "after": new.get(oid, "not_checked"),
            }
            for oid in sorted(old.keys() | new.keys())
            if old.get(oid, "not_checked") != new.get(oid, "not_checked")
        ]
    return out


def assumptions(interventions: List[Mapping[str, Any]], names: Mapping[str, str]) -> List[str]:
    lines = []
    for item in interventions:
        name = names.get(item.get("objectId") or "", "") or "Object"
        if item["type"] == "anchor_assumed":
            lines.append(
                f"{name} anchoring is assumed (anchor_assumed); this does not confirm a real "
                "fix was installed."
            )
        else:
            lines.append(
                f"{item['type']} is assumed for {name.lower()}; this does not confirm it was done."
            )
    return [*lines, SAME]


def compare(before: Dict[str, Any], after: Dict[str, Any], room) -> Dict[str, Any]:
    names = {o["id"]: str(o["label"]).replace("_", " ").capitalize() for o in room["objects"]}
    return {
        "apiVersion": "v1",
        "moduleId": after["moduleId"],
        "scenario": after["scenario"],
        "baseline": before,
        "withInterventions": after,
        "diff": diff(before, after),
        "assumptions": assumptions(after["interventions"], names),
    }


# --- Runs --------------------------------------------------------------------------------


def as_fixture(result: Dict[str, Any]) -> Dict[str, Any]:
    return {**result, "source": FIXTURE_SOURCE}


def generate(cache_dir: Path) -> Dict[Path, Any]:
    room = load(ROOM_DIR / "room.json")
    anchored = [{"type": "anchor_assumed", "objectId": ANCHORED_OBJECT}]
    out: Dict[Path, Any] = {}

    shake_req = load(FIXTURES / "earthquake.run-request.json")
    shake_base = run(room, shake_req, [], "physics_shake")
    shake_anch = run(room, shake_req, anchored, "physics_shake")
    out[ROOM_DIR / "earthquake.compare.shake.json"] = compare(
        as_fixture(shake_base), as_fixture(shake_anch), room
    )

    mj_req = load(FIXTURES / "earthquake.run-request.mujoco.json")
    mesh_bytes = meshes(room)
    mj_base = run(room, mj_req, [], "physics_mujoco", mesh_bytes, cache_dir)
    mj_anch = run(room, mj_req, anchored, "physics_mujoco", mesh_bytes, cache_dir)
    out[ROOM_DIR / "earthquake.run.mujoco.json"] = as_fixture(mj_base)
    out[ROOM_DIR / "earthquake.compare.mujoco.json"] = compare(
        as_fixture(mj_base), as_fixture(mj_anch), room
    )
    out[POSES_DIR / "earthquake.poses.json"] = api.get_poses(mj_base["runId"])
    out[POSES_DIR / "earthquake.anchored.poses.json"] = api.get_poses(mj_anch["runId"])
    return out


def run(room, request, interventions, engine, mesh_bytes=None, cache_dir=None):
    req = {**copy.deepcopy(request), "interventions": interventions}
    kwargs = {"engine": engine}
    if engine == "physics_mujoco":
        kwargs.update(meshes=mesh_bytes, cache_dir=cache_dir, coacd_budget_s=OFFLINE_BUDGET_S)
    return api.run_module("earthquake", room, req, **kwargs)


# --- Report ------------------------------------------------------------------------------


def axis_report(room: Mapping[str, Any]) -> List[str]:
    """``dimensionsM`` ÷ GLB extent per axis. Equal ratios mean the GLB's axes match the
    twin's width/height/depth (the viewer fits each axis); a mismatch flags a swapped or
    rotated mesh. Clamped axes differ by design."""
    lines = []
    for obj in room["objects"]:
        path = GLB_DIR / f"{obj['id']}.glb"
        if not path.is_file():
            continue
        b = local_bounds(path.read_bytes())
        ext = [hi - lo for lo, hi in zip(b["min"], b["max"])]
        d = obj["dimensionsM"]
        ratios = [
            d[k] / e if e > 0 else float("nan") for k, e in zip(("width", "height", "depth"), ext)
        ]
        lines.append(
            f"{obj['id']} {obj['label']:16s} glb {ext[0]:.3f} {ext[1]:.3f} {ext[2]:.3f}  "
            f"ratio {ratios[0]:.3f} {ratios[1]:.3f} {ratios[2]:.3f}"
        )
    return lines


def events_table(docs: Mapping[Path, Any]) -> List[str]:
    rows = []
    for name in ("earthquake.compare.shake.json", "earthquake.compare.mujoco.json"):
        doc = docs[ROOM_DIR / name]
        for label, result in (
            ("baseline", doc["baseline"]),
            ("anchored", doc["withInterventions"]),
        ):
            events = ", ".join(
                f"{e['objectId']} {e['event']}"
                + (f"→{e['targetId']}" if "targetId" in e else "")
                + f" {e['timeSec']}s ({e['severity']})"
                for e in result["events"]
            )
            ver = ", ".join(
                f"{v['objectId']} {v['engine']}/{v['analytic']} "
                f"{v['massSensitivity']} {v['status']}"
                for v in result.get("verification") or []
            )
            rows.append(f"{result['engine']:15s} {label:9s} | {events or '—'} | {ver or '—'}")
    return rows


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument(
        "--check", action="store_true", help="compare with the files, write nothing"
    )
    parser.add_argument(
        "--cache-dir", type=Path, default=Path(tempfile.gettempdir()) / "safetwin-coacd"
    )
    args = parser.parse_args()

    docs = generate(args.cache_dir)
    stale = []
    for path, doc in docs.items():
        text = dump(doc)
        if args.check:
            if not path.is_file() or path.read_text(encoding="utf-8") != text:
                stale.append(path)
        else:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text, encoding="utf-8")
    for row in events_table(docs):
        print(row)
    for line in axis_report(load(ROOM_DIR / "room.json")):
        print(line)
    if stale:
        print("stale:", *[str(p.relative_to(REPO)) for p in stale], sep="\n  ")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
