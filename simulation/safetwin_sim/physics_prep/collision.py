"""Collision geometry: CoACD convex hulls with a hull cap, a time budget and a cache.

CoACD (Wei et al., "Approximate Convex Decomposition for 3D Meshes with Collision-Aware
Concavity and Tree Search", SIGGRAPH 2022; https://github.com/SarahWeiii/CoACD) splits a
mesh into convex parts. MuJoCo collides each mesh geom as its convex hull, so one geom
per CoACD part gives non-convex furniture (a sofa's seat and back) the right contacts.

* **Hull cap:** ``max_convex_hull`` (default 8 per object).
* **Time budget:** CoACD runs in a separate process; if it does not finish within
  ``budget_s`` it is stopped and the object falls back to its bounding box.
* **Box fallback:** also used for meshes CoACD cannot process, for objects without a mesh
  (``primitive_fallback``) and for any error. ``method`` says which one was used.
* **Cache:** results are stored as JSON under ``cache_dir`` keyed by the mesh hash and
  the CoACD parameters, so a room is decomposed once.

Parameters (measured on an Apple M2 with an L-shaped sofa, true volume 0.970 m³):

* ``preprocess_mode="off"``. CoACD's voxel-remeshing pre-pass inflated the hulls of the
  watertight sofa (1.08–1.13 m³ at preprocess resolution 30–50) and shrank those of the
  same sofa with one face removed (0.62–0.72 m³, 6–8 hulls, 3–6.5 s). Without it: 0.970
  and 0.971 m³, 3–4 hulls, ~0.13 s.
* Coarser search than the library defaults (threshold 0.1, resolution 1000, 60 MCTS
  iterations, 10 nodes instead of 0.05 / 2000 / 150 / 20): furniture-scale contacts
  don't need fine concavity. The defaults took 6 s for the same sofa.
* ``seed=0``: the output is deterministic.
"""

from __future__ import annotations

import json
import multiprocessing as mp
from dataclasses import dataclass, field
from pathlib import Path
from typing import List, Optional, Sequence, Tuple

import numpy as np
import trimesh

from safetwin_sim.physics_prep.mesh import mesh_hash

COACD_PARAMS = {
    "threshold": 0.1,
    "preprocess_mode": "off",
    "resolution": 1000,
    "mcts_iterations": 60,
    "mcts_nodes": 10,
    "seed": 0,
}
MAX_HULLS = 8
BUDGET_S = 20.0
"""Default CoACD time budget per mesh, for live requests."""
OFFLINE_BUDGET_S = 180.0
"""Budget for offline/demo builds (#105): on Computer 1 single meshes took up to 66 s, so
20 s fell back to boxes. The budget is not in the hull cache key, so it is a one-time
cost per mesh."""
CACHE_VERSION = 1

Hull = Tuple[List[List[float]], List[List[int]]]


@dataclass
class Collision:
    """``method`` is ``coacd`` or ``box`` (contract ``Object.collision.method``)."""

    method: str
    hulls: List[Hull] = field(default_factory=list)
    reason: Optional[str] = None
    cached: bool = False

    @property
    def hull_count(self) -> int:
        return len(self.hulls) if self.method == "coacd" else 1


def box_collision(reason: str) -> Collision:
    return Collision(method="box", reason=reason)


def coacd_collision(
    mesh: Optional[trimesh.Trimesh],
    *,
    max_hulls: int = MAX_HULLS,
    budget_s: float = BUDGET_S,
    cache_dir: Optional[Path] = None,
) -> Collision:
    """Decompose ``mesh`` (already in the object frame, metres) or fall back to a box."""
    if mesh is None:
        return box_collision("no mesh (primitive fallback)")
    params = {**COACD_PARAMS, "max_convex_hull": int(max_hulls)}
    key = f"{mesh_hash(mesh)}-{_params_hash(params)}"
    cache_file = Path(cache_dir) / f"{key}.json" if cache_dir else None
    if cache_file and cache_file.is_file():
        data = json.loads(cache_file.read_text(encoding="utf-8"))
        return Collision(
            method="coacd", hulls=[(h["v"], h["f"]) for h in data["hulls"]], cached=True
        )

    vertices = np.asarray(mesh.vertices, dtype=float)
    faces = np.asarray(mesh.faces, dtype=np.int64)
    hulls, error = _run_with_budget(vertices, faces, params, budget_s)
    if error:
        return box_collision(error)
    hulls = [(_round(v), [list(map(int, t)) for t in f]) for v, f in hulls if len(f)]
    if not hulls:
        return box_collision("CoACD returned no hulls")
    if cache_file:
        cache_file.parent.mkdir(parents=True, exist_ok=True)
        payload = {
            "version": CACHE_VERSION,
            "params": params,
            "hulls": [{"v": v, "f": f} for v, f in hulls],
        }
        cache_file.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    return Collision(method="coacd", hulls=hulls)


def _run_with_budget(vertices, faces, params, budget_s):
    ctx = mp.get_context("spawn")
    queue = ctx.Queue(maxsize=1)
    proc = ctx.Process(target=_coacd_worker, args=(vertices, faces, params, queue), daemon=True)
    proc.start()
    try:
        status, payload = queue.get(timeout=budget_s)
    except Exception:
        proc.terminate()
        proc.join(5)
        return None, f"CoACD exceeded the {budget_s:g} s budget"
    proc.join(5)
    if status != "ok":
        return None, f"CoACD failed: {payload}"
    return payload, None


def _coacd_worker(vertices, faces, params, queue) -> None:  # runs in a child process
    try:
        import coacd

        coacd.set_log_level("error")
        parts = coacd.run_coacd(coacd.Mesh(vertices, faces), **params)
        queue.put(("ok", [(np.asarray(v).tolist(), np.asarray(f).tolist()) for v, f in parts]))
    except Exception as exc:  # report, the parent falls back to a box
        queue.put(("error", f"{type(exc).__name__}: {exc}"))


def _round(vertices: Sequence[Sequence[float]]) -> List[List[float]]:
    return [[round(float(c), 6) for c in v] for v in vertices]


def _params_hash(params) -> str:
    import hashlib

    blob = json.dumps({"v": CACHE_VERSION, **params}, sort_keys=True).encode()
    return hashlib.sha256(blob).hexdigest()[:12]
