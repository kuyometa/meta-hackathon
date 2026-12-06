# safetwin-sim

SafeTwin AI simulation library (owner: simulation-worker, see `CLAUDE.md`). It holds
the deterministic, seeded engines, the Safety Module definitions and the SAM pipelines.
It is a **plain Python library**: no HTTP layer, no model keys, no AI calls inside engines.
The backend imports it.

## Setup

Python ≥ 3.9. Runtime dependencies (ADR-0004, #52, #70): `mujoco` (Apache-2.0),
`coacd==1.0.14` (MIT) and `trimesh==4.12.2` (MIT), used only by `physics_mujoco` and
physics prep; `physics_shake`, perception, the verifier and the module API stay stdlib-only.

`mujoco` is pinned per Python version with environment markers:

| Python | mujoco | Where |
|---|---|---|
| ≥ 3.10 | **3.8.0** (binary wheels cp310–cp314, macOS arm64 and Windows x64) | Computer 1 (Windows, 3.14): **the demo backend; demo and cached runs come from here** |
| < 3.10 | 3.3.7 (the last release with cp39 wheels) | Computer 3 (macOS, 3.9.6): development and tests |

`requirements-dev.lock` is the exact environment of Computer 3. On Python ≥ 3.10 install
from the pyproject instead: `pip install "./simulation[dev]"`. All file reads use
`encoding="utf-8"` (Windows defaults to cp1252).

```bash
cd simulation
python3 -m venv .venv
.venv/bin/pip install -r requirements-dev.lock
.venv/bin/pytest -q
.venv/bin/ruff check . && .venv/bin/ruff format --check .
```

## Public interface

```python
from safetwin_sim import run_physics_shake, ground_motion_from_scenario, PhysicsShakeInputError

result = run_physics_shake(
    room_session,            # dict: spec §7.2 RoomSession (objects §7.1, openings, room.dimensionsM)
    scenario,                # dict: {"id", "durationSec", "groundMotion": {"type": "synthetic_sine",
                             #        "amplitudeM", "frequencyHz", "seed"}}
    interventions=[],        # e.g. [{"type": "anchor_assumed", "objectId": "obj_01"}]
    module_id="earthquake",  # keyword-only
    run_id=None,             # keyword-only; default: "run_<module>_<hash of inputs>"
)
# -> dict in the spec §7.5 ModuleRunResult shape, source "engine"
```

- **Deterministic:** the same room, scenario (incl. seed) and interventions give an
  identical dict, including `runId`.
- **Errors:** invalid or missing inputs (no `groundMotion`, non-positive dimensions,
  negative seed, …) raise `PhysicsShakeInputError` (a `ValueError`). The backend
  maps it to `400`/`422`.
- **Interventions read by this engine:** `anchor_assumed` and `move_object`
  (`params.position`, `params.rotation`). The engine ignores other types; they belong
  to other modules.
- `ground_motion_from_scenario(scenario)` returns the exact signal the engine uses
  (`displacement(t)` in m, `acceleration(t)` in m/s²), so playback can shake the room
  in sync with the events.

### Safety Modules: `run_module()` (#18)

This is the entry point for the backend's module loader. Modules are data in
`simulation/modules/<id>/module.json` (validated against
`contracts/schemas/safety-module.schema.json`). Each one is dispatched to its engine,
and nothing is hard-coded per module.

```python
from safetwin_sim import run_module, load_module, list_module_ids

list_module_ids()                     # ["earthquake"]
load_module("earthquake")             # parsed module.json (fresh copy)
result = run_module("earthquake", room_session, run_request)
# room_session: contracts/schemas/room-session; run_request: module-run-request
# -> ModuleRunResult (validates against module-run-result.schema.json), source "engine"
```

- **Scenario:** a preset `id` without `groundMotion` is completed from the module's
  presets (Light / Moderate / Strong training shake). A scenario with its own
  `groundMotion` is used as given and checked by the engine. A missing scenario, or an
  unknown id without `groundMotion`, raises `InvalidRunRequestError`.
- **Interventions** must be listed in the module's `interventions`, otherwise
  `InvalidRunRequestError`. `lower_heavy_items` and `keep_exit_clear` are allowed but not
  modelled by physics_shake v0. The result states this in `summary.limitations`
  instead of ignoring them silently.
- **Errors**, all `ValueError` subclasses:

  | Error | Status |
  |---|---|
  | `UnknownModuleError` | 404 |
  | `InvalidRunRequestError` | 422 |
  | `UnsupportedEngineError` | 422 |
  | `PhysicsShakeInputError` | 422 |

- **Determinism:** the same inputs give an identical result, including `runId`. Inputs
  are not modified.
- The earthquake `hazardRules[].params` mirror the engine constants. A test keeps them
  in sync.
- `sourceRefs` uses `src_afad_home_preparedness`. `contracts/README.md` marks it as a
  placeholder to verify before the demo.

### Perception (fal SAM 3 / SAM 3D → twin, ADR-0003, #32)

The backend makes the fal calls (`FAL_KEY` lives only on Computer 1) and passes JSON and
GLB bytes in. These functions are pure: no network, no keys.

```python
from safetwin_sim.perception import (
    detections_from_fal, build_twin_objects, local_bounds, normalize_glb, glb_stats)

dets = detections_from_fal(fal_sam3_json, "sofa")   # [{label, maskIndex, confidence, bbox2d}]
entries = [{"label": "sofa", "translation": [...], "scale": [...], "rotation": [...],
            "boundsLocal": local_bounds(glb_bytes)}, ...]          # fal object_index order
twin = build_twin_objects(entries, detections=dets_aligned_by_index)
# -> {"room": {"dimensionsM"}, "objects": [Object...], "glbRoots": {objectId: TRS}, "warnings"}
glb_out = normalize_glb(glb_bytes, **twin["glbRoots"]["obj_01"])   # object-frame GLB
glb_stats(glb_out)   # {"triangles", "textures", "bytes", "warnings"} vs 20k / 1024² / 2 MB
```

**Convention (tested):**
- **fal camera frame:** +x = photo-left, +y = up, +z = away from the camera, meters. A
  GLB vertex `v` sits at `translation + scale ⊙ v`. fal's `rotation` is already baked
  into the GLB and is **not applied again**.
- **Room frame:** camera → room is a **180° rotation about y**, `(x, y, z) → (−x, y, −z)`.
  Photo-left becomes room −x, the camera side is +z, and objects face +z. The farthest
  object from the camera gets the lowest z.
- **Translation:** y = 0 is the lowest bottom of the floor-standing objects. x = z = 0
  is the centre of all objects' footprint.
- **Wall-mounted labels** (default `television, tv, shelf, curtain, window, socket`)
  don't define the floor and keep their height (`attributes.mount: "wall"`).
- **Objects:** `rotation [0,0,0]`, `dimensionsM` = scaled GLB bounds (width x, height y,
  depth z), `source: "model_estimate"`. `confidence` is `null` because SAM 3D gives no
  metric-scale guarantee and the user confirms in the twin editor. Other fields:
  `source: "sam3"`, `asset.kind: "sam3d"`, `anchored: "unknown"`.
- **Room size:** the objects' extent + 0.3 m on each side (`model_estimate`). After
  the metric scale (#78) the walls are the footprint + 0.1 m (#103).
- **GLB normalization:** the scene is wrapped in one root node (TRS = **no rotation**,
  `scale`, translation to the base-footprint centre). The positions get the 180°
  camera→room turn, but SAM 3D's mesh axes are already turned 180° against the pose frame,
  so turning the mesh too showed every object back to front (#103; checked with
  `glb.tall_end`: the bed headboard, chair backs and the bookshelf back end up at −z, away
  from the camera). Vertices and the BIN chunk are
  untouched. The result is in the scene.v1 object frame: meters, base-footprint origin,
  +z front.

Snapping to the floor and separating overlaps is the layout fix (#33).

### Automatic metric scale, wall items, openings (#78, ADR-0005)

`make_metric_twin(room_session, priors)` → `{"roomSession", "report"}` runs the three
steps below on the perception output; each is also public. `priors` = `{label: (w, h, d)}`
from the backend's category table (#56); simulation has no size table.

1. `apply_metric_scale(objects, room, priors)`: for each anchor (bed, desk, chair,
   office_chair, armchair, sofa, bookshelf, wardrobe, door, air_conditioner) the sorted
   SAM 3D axes are divided into the sorted prior axes; `s` = median of all ratios (< 2
   anchors → no scale + warning). Positions, sizes and room × `s`.
   - **Clamp:** the viewer fits each mesh to `dimensionsM`, so only standard-size
     categories are clamped (the anchors plus table, dresser, tv_stand). An axis outside
     `[prior / 1.5, prior × 1.5]` (bed height 0.3–1.3 m for headboards) is set to the
     prior and flagged.
   - Decor and soft items keep their scanned shape, except physically impossible values
     (rug height, curtain depth).
   - The priors stay the backend's #56 table. **Room:** footprint + 0.3 m, ≥ 2.5 × 2.5 m,
   re-centred; ceiling 2.6 m (prior). `confidence` 0.7 (anchor IQR ≤ 10% of `s`) … 0.3
   (≥ 50%), halved when clamped (a UI label, not a probability).
2. `openings_from_detections(objects, room)`: `door` / `window` entries → `openings[]`
   on the nearest wall (width = larger horizontal extent, y = 0 for doors, sill for
   windows), removed from the objects; no door → a warning (tap to mark it).
3. `fix_layout(..., mount_walls=True)`: wall-mounted labels (air_conditioner,
   picture_frame, curtain, mirror, tv_wall, wall_shelf; the label beats a stale
   `mount: floor`) keep their height, move onto the nearest wall with their back to it
   (yaw faces the room), stay below the ceiling, and become `mobility: static`,
   `mount: wall`. Both engines treat `mount: wall` like anchored. Rugs take no part in
   the overlap pass.

`yaw_from_rotation(q)` / `snap_yaw_to_wall(yaw, position, room)` (20°) convert SAM 3D's
camera-frame quaternion to a room yaw.

On the real scan (`contracts/fixtures/demo35`, #77): `s` = 1.508, bed 2.00 m long,
office chair 0.98 m, desk 0.44 → 0.75 m (clamped), bed 1.04 m and picture frame
0.35 m as scanned, ceiling 2.6 m, AC and picture frame
on their walls and static, no bookshelf/AC overlap.

### Layout fix (#33)

```python
from safetwin_sim.layout_fix import fix_layout

out = fix_layout(objects, room["dimensionsM"])   # room dims optional (bounds clamp)
# -> {"objects": corrected copy, "moves": [{objectId, axis, deltaM, reason}], "warnings": [...]}
```

This runs after the perception pipeline and before physics and rendering. It is pure
and deterministic, and never modifies its input.
1. **One floor:** floor-standing objects get base y = 0. Wall objects are left exactly
   as they are: `attributes.mount == "wall"`, or a label in
   `television, tv, shelf, curtain, window, socket` (configurable). `mount: "floor"`
   overrides the label.
2. **Overlaps (x/z):** footprints come from `dimensionsM` and the yaw. Of each
   overlapping pair, the **smaller by volume** moves along the least-overlap axis, away
   from the other, by the overlap + **3 cm**. The largest object stays. There are at
   most 30 passes, and objects stay inside the room.
   - If the room edge blocks that move, it tries the other axis, then the far side of
     the larger object. This is an addition to the human's reference.
   - Overlaps that are still left are reported in `warnings`.

### Playback keyframes (`contracts/scene/`, scene.v1, #9)

```python
from safetwin_sim.playback import build_scene

scene = build_scene(room_session, scenario, run_result)   # run_result from the same room/scenario
# -> scene.v1 document for ModuleRunResult.playback.scene (keyframesUrl stays null)
```

- `groundShake` holds the engine's own signal (axis `[1, 0, 0]`, phase, ramp).
- Each moving object gets a keyframe track (≤ 30 Hz, position + quaternion `[x,y,z,w]`).
  The last keyframe is the final pose.
- There is one marker per event: `timeSec` is the motion onset, and for
  `path_obstructed` it is the landing.
- tip/fall rotate about the front-bottom edge over `sqrt(2·h_cg/g)`.
- The wobble (±0.05 rad, 2 cycles) and slide (0.1 m) curves are **visual
  placeholders**, not computed.
- On the demo room it reproduces `contracts/scene/fixtures/earthquake.playback.json`
  exactly (tested).

## physics_shake v0: model and assumptions

Every output is "observed in this simplified scenario" (spec §10). This is not a
structural or seismic assessment, and there are no magnitudes or regional risk.

| Item | Value / rule | Why |
|---|---|---|
| Ground motion | `x(t) = e(t)·A·sin(2πft + φ)`, φ from `random.Random(seed)` | spec §10 synthetic sine; the seed fixes the phase |
| Ramp `e(t)` | linear 0 → 1 over the first 60 % of `durationSec` | events spread over the run instead of all in the first cycle (assumption) |
| Acceleration | `a(t) = e(t)·A·(2πf)²·sin(2πft + φ)` | ramp derivative terms neglected (< 1 % for the presets) |
| Body | rigid uniform block from `dimensionsM`, checked along its **depth** axis | least stable direction (worst case); mass not needed |
| Tip | `|a| > g·depth/height`, toward local **+z (front)** | quasi-static overturning of a rigid block |
| Slide | `|a| > μ·g`, **μ = 0.4** | Coulomb friction. Engineering ToolBox lists 0.25–0.5 for dry wood on wood ([source](https://www.engineeringtoolbox.com/friction-coefficients-d_778.html)) |
| Wobble | `|a| > 0.5·g·depth/height` with no tip or slide | rule-of-thumb assumption |
| Fall | a tip of an object whose base is above 0.05 m (e.g. TV on a stand) | |
| Anchored | `physics.anchored == "yes"` or `anchor_assumed` → no events | `"unknown"` is treated as free-standing (conservative) |
| Landing | tipped block covers its width × (height + base height) in front of it | |
| Route | floor-level opening (bottom edge ≤ 0.05 m): approach zone of opening width × **1.0 m** into the room | windows above the floor are not routes |
| `path_obstructed` | landing footprint overlaps a route zone, at `t_tip + sqrt(2·h_cg/g)` | free-fall time of the centre of mass (simple estimate) |
| Severity | tip/fall/path: `high` if height ≥ 1.2 m (path always `high`), else `medium`; slide `medium`/`low`; wobble `low` | |
| Time step | 0.01 s; times rounded to 0.01 s | |

Units: meters, seconds, radians, m/s². The frame follows `contracts/README.md`: y up,
origin at the floor centre, `position` = centre of the base footprint, Euler XYZ
rotation, local +z = front.

**Moderate preset** (A = 0.025 m, f = 1.5 Hz, seed 42, 5 s): peak a ≈ 2.22 m/s². The
0.8 × 1.9 × 0.3 m bookshelf (tip threshold 1.55 m/s²) tips at 2.36 s and blocks
`door_01` at 2.80 s. With `anchor_assumed` it does not move.

## physics_mujoco: shake table and box test (#52)

`safetwin_sim.engines.physics_mujoco` (skeleton; room events, verifier and the earthquake
module follow in #54/#55). The MJCF is built in code, in the room frame (y up, meters,
`gravity = (0, -9.81, 0)`): a floor body on two slide joints (x, z) whose position and
velocity are set every step to the seeded training shake
`d(t) = e(t)·A·sin(2πft + φ)` (same φ draw as `physics_shake`), plus free boxes.

```python
from safetwin_sim.engines.physics_mujoco import Box, FloorMotion, simulate, tip_onset

box = Box("bookcase", width=0.8, height=1.9, depth=0.3)
tr = simulate([box], FloorMotion(amplitude_m=0.05, frequency_hz=1.5, seed=42, ramp_s=3.0), 5.0)
tr.positions, tr.quaternions   # (samples, boxes, 3) COM / (samples, boxes, 4) [w,x,y,z]
tip_onset(tr, 0)               # {"timeSec", "acceleration"} or None
```

| Setting | Value | Why |
|---|---|---|
| timestep | 1 ms | |
| contact `solref` | (0.002 s, 1) | MuJoCo's default (0.02 s) is soft: boxes rock at 0.6–0.85 × tan(α)·g. 0.002 s is the stiffest the docs allow at 1 ms (time constant ≥ 2 × timestep, mujoco.readthedocs.io/en/3.3.7/modeling.html, Solver parameters) |
| floor mass | 1e6 kg | the floor is kinematic; a light floor (1000 kg) couples boxes through contact impulses |
| box friction (test) | 1.0 | above tan(α) of every test box, so they rock, not slide |
| uplift tilt | 1e-4 rad | 10 × the contact-compliance tilt at rest |

**Box test** (`tests/test_mujoco_box.py`): floor shaken along the depth axis with a 60 s
linear ramp; onset = peak |floor acceleration| up to first uplift, compared with the
rigid-block threshold tan(α)·g, α = atan(d/h) (Housner 1963, BSSA 53(2)):

| Box (w × h × d, m) | α | tan(α)·g (m/s²) | onset 1 Hz | onset 2 Hz |
|---|---|---|---|---|
| bookcase 0.8 × 1.9 × 0.3 | 9.0° | 1.55 | 1.066 × | 1.060 × |
| dresser 1.0 × 1.2 × 0.5 | 22.6° | 4.09 | 1.028 × | 1.026 × |
| cabinet 0.6 × 0.8 × 0.4 | 26.6° | 4.91 | 1.016 × | 1.021 × |

Runtime: 10 s of simulation with 3 boxes ≈ 0.1 s wall on an Apple M2 (60 s ≈ 0.9 s).

## Verifier (#53, spec §10)

`safetwin_sim.verifier.verify(objects, motion, engine_outcomes, rerun=None)` →
`ModuleRunResult.verification[]` entries (contract v1.3, PR #62). Stdlib only and
engine-agnostic: it takes plain outcomes and a `FloorAcceleration` (room x/z samples).

```python
from safetwin_sim.verifier import (FloorAcceleration, floor_acceleration_from_physics_shake,
                                   outcomes_from_events, verify)

motion = floor_acceleration_from_physics_shake(scenario)          # or FloorAcceleration(dt, x, z)
outcomes = outcomes_from_events(result["events"], [o["id"] for o in room["objects"]])
verify(room["objects"], motion, outcomes, rerun=lambda scale: outcomes_at(scale),
       worst_case_direction=True)                                  # True for physics_shake
# [{"objectId": "obj_06", "engine": "no_tip", "analytic": "no_tip",
#   "massSensitivity": "stable", "status": "agree"}, ...]
```

* **Checked objects:** listed in `engine_outcomes`, height ≥ 1.2 m and base ≤ 0.05 m
  (same cut-offs as `physics_shake`). Anchored objects (`physics.anchored == "yes"` or
  `anchored_ids`) are `no_tip` with a note. Other objects get no entry.
* **Analytic:** rigid rocking block (Housner 1963; Makris & Roussos 2000, eq. 1–3):
  uplift at |a| > g·tan(α), `θ'' = −p²[sin(α·sgnθ − θ) + (a/g)·cos(α·sgnθ − θ)]`,
  `p² = 3g/4R`, restitution `r = 1 − 1.5·sin²α` at each impact, overturn at |θ| ≥ α.
  RK4, 4 substeps per sample. Checked about both base axes (motion projected onto the
  object's width and depth, or the full magnitude with `worst_case_direction=True`).
  Uniform block (COM at h/2), no sliding.
* **Mass sensitivity:** `rerun(0.8)` and `rerun(1.2)`: `stable`, `flips_at_-20%`,
  `flips_at_+20%`, `flips_both`, or `not_run` without a rerun.
* **Status:** `agree` only if engine = analytic and the mass result is `stable`;
  otherwise `uncertain`. It never upgrades anything.

Cross-check against `physics_mujoco` (#52) on the same motions (bookcase 0.8×1.9×0.3 m,
dresser 1.0×1.2×0.5 m; 0.75–3 Hz; peak 1–8 m/s²): **58/60 outcomes agree**. The two
disagreements are the dresser near its overturning boundary at 1 Hz, where an
`uncertain` is appropriate. On the moderate `physics_shake` preset the bookshelf
exceeds the quasi-static rule (2.22 > 1.55 m/s²) and the engine tips it, but the
dynamic model only rocks it. The verifier reports `uncertain` there.

## Physics prep (#54, spec §10)

`safetwin_sim.physics_prep.prepare_room(room_session, meshes, *, anchored_ids, cache_dir)`
→ `{"mjcf": str, "objects": [PreparedObject], "warnings": [...]}`. `meshes` maps
`objectId` → normalized GLB (bytes or path, object frame from perception #32); objects
without a mesh, or with `asset.kind == "primitive_fallback"`, become boxes.

| Step | What | Assumption / source |
|---|---|---|
| Metric scale | per-axis factor so the mesh bbox = confirmed `dimensionsM`; re-centred (x/z centred, bottom at y = 0) | SAM 3D has no metric guarantee (ADR-0003) |
| Collision | CoACD hulls, ≤ 8 per object, 20 s budget in a child process, cached as JSON by mesh SHA-256 + params; box fallback on failure/timeout | `preprocess_mode="off"`, threshold 0.1: on an L-shaped sofa (0.970 m³) the hulls are 0.970 m³ (3 hulls, ~0.13 s); the voxel pre-pass inflated or shrank them by 11–36 % |
| Mass | `physics.massKg`; missing → `PhysicsPrepError` (no guessing) | backend estimator (#61) fills it |
| Inertia | watertight mesh → uniform density `m/V` (trimesh); else solid box `m(h²+d²)/12 …` | uniform density |
| COM | centroid; `physics.comHeightM` raises it (top-heavy contents), inertia kept about the new COM | contents' distribution unknown |
| Friction | `physics.friction`, else 0.4 | Engineering ToolBox wood–wood 0.25–0.5, as `physics_shake` |
| Room MJCF | floor body on slide joints `floor_x`/`floor_z` (driven by the engine), floor plate + 4 walls 0.1 m thick on it, door gap with lintel, windows solid; object body frame = `Object.transform` (base-footprint centre), COM as `<inertial pos>`; anchored objects welded to the floor body | contact `solref` 0.002 and 1e6 kg floor from #52 |

The same twin, meshes and parameters give the same MJCF text.

## Layout

```
simulation/
  pyproject.toml, requirements-dev.lock
  modules/earthquake/module.json   # Safety Module definitions (data)
  safetwin_sim/            # the package (public names in __init__.py)
    api.py                 # run_module(), load_module()
    engines/physics_shake.py
    engines/physics_mujoco/  # MuJoCo shake table (#52)
    verifier/              # Housner rocking block + mass sensitivity (#53)
    physics_prep/          # metric scale, CoACD hulls, inertia, room MJCF (#54)
    perception/            # fal SAM 3 / SAM 3D -> twin, GLB tools
  tests/                   # pytest; small JSON fixtures + contracts/, no GPU, no downloads
```

### Accessibility `reach_and_path` (#176, beta)

`run_module("accessibility", room, {"profile": {}, "interventions": [...]})` runs wheelchair
rule checks on the confirmed room. Findings only, no events or playback. Footprints are
rectangles from `position`, `dimensionsM` and yaw. The rug and wall items are not obstacles.
- `door_too_narrow`: the door is narrower than 0.8 m.
- `door_approach_space`: less than 1.2 m of clear floor in front of the door, over its width.
- `target_approach_blocked`: no free 0.76 × 1.22 m slot along the open long side of the
  desk or bed.
- `no_turning_space`: no free 1.5 m circle on the floor.
- `out_of_seated_reach`: a bookshelf, cabinet or wardrobe taller than 1.22 m.

`move_object` removes an object as an obstacle and drops its findings. `measure()` returns
the geometry behind each rule. The thresholds are common wheelchair guidance (#175), not a
building code.

### Child Safety `static_rules` (#166, beta)

`run_module("child_safety", room, {"profile": {"childAgeYears": 3}, "interventions": [...]})`
runs three rule checks on the confirmed room. Nothing is simulated: `events` is empty and
the hazards are `findings` with `evidence: rule_check`.
- `tall_furniture_unanchored` (high): floor-standing, ≥ 1.2 m, not anchored (`unknown`
  counts as not anchored).
- `object_on_tall_furniture` (medium): `attributes.supportedBy` a ≥ 1.2 m object, or its base
  within 0.15 m of that object's top.
- `climbable_near_window` (medium): floor-standing, ≤ 1.0 m, within 0.5 m of the window
  wall and in front of the window (a `window` opening, else the curtain).

`anchor_assumed` and `move_object` drop the affected findings; other interventions are listed
as not modelled. The thresholds are the #165 contract's heuristics, not a measured standard.

### Merge views (#105, ADR-0006)

`merge_views([{"viewId", "roomSession"}, ...]) -> (roomSession, report)` merges per-photo
metric twins into one.
- **Reference:** the view with the most anchors.
- **Matching:** the other views join one at a time (the one with the most matches first), matched by label and size (±35%).
- **Fit:** a floor-plane rigid fit (yaw + x/z) from the best 2-point proposal, refined by least squares. With one shared object, the yaw is a multiple of 90° that keeps the footprint smallest (`single_match`).
- **Check:** the RMS residual, including every unambiguous same-label pair, must be ≤ 0.5 m, otherwise `MergeError`.
- **De-duplication:** duplicates keep the more completely seen copy (`bbox2d` × confidence) at the mean position.
- **Room:** room box, walls, layout fix and openings run again on the merged set.
- **Ids:** `obj_01…`; `attributes.viewId` / `viewIds` say which photo each object came from.

### physics_mujoco earthquake run (#55)

`run_module("earthquake", twin, request, engine="physics_mujoco", meshes=None, cache_dir=None)`
→ `ModuleRunResult` with `verification[]` and `playback.format = "poses.v2"`;
`get_poses(runId)` returns the 60 fps poses (`runs/{runId}.poses.json` is the
`keyframesUrl` the backend serves). Without `mujoco`/`coacd`/`trimesh` it raises
`UnsupportedEngineError`, and the backend falls back to `physics_shake`. The module default
is still `physics_shake`.

- **Drive:** `scenario.motion` (`synthetic_floor`: peak g, Hz, azimuth, seed), with
  amplitude = peak / (2πf)² and the same 60% ramp and seeded phase as `physics_shake`.
  Presets without `motion` take `api.MOTION_PRESETS` (Light/Moderate/Strong 0.2/0.5/0.8 g,
  0.75 Hz, 40°, seed 42, from the contract and the leader's request fixture).
- **Run:** physics prep (#54) → 0.3 s settle with a still floor → shake at a 1 ms step.
  Events are checked every 4 ms. The thresholds are reporting choices, listed in
  `room_run.py`:
  - tip (COM past the base edge, or ends leaning over) / fall (base starts raised);
  - slide ≥ 5 cm;
  - wobble > 0.5° or > 1 cm;
  - collide / on_bed (new contact; on_bed when a tipped object lands on a bed);
  - path_obstructed (ends in a door's 1 m approach zone).
- **Interventions:**
  - `anchor_assumed`: welded to the floor/wall body;
  - `move_object`;
  - `lower_heavy_items`: an assumption, COM at 40% of the height. It is stated in the
    limitations.
  - Wall-mounted items (`attributes.mount: wall`) are welded too.
- **Verifier:** rocking block (#53), now using `physics.comHeightM`, plus ±20% mass re-runs.
- **Cache:** an in-process cache of the last 32 runs, keyed by `runId`. The `runId` hashes
  the twin, mesh bytes, scenario, seed and interventions.
- **Runtime:** demo room (boxes) ≈ 1 s for all 3 runs. Real scan with 9 SAM 3D meshes:
  24.8 s cold (CoACD), 0.7 s with the hull cache.

