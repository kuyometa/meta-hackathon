# SafeTwin AI contracts (v1)

Owned by the leader. Each change is a `type:contract` PR reviewed by every affected owner
(protocol §7, §12). Source: [spec §6.1 and §7](../docs/spec/SafeTwin-AI-Project-Specification.md),
mapped to folders by [ADR-0001](../docs/adr/0001-stack-and-module-ownership.md).

| Path | What |
|---|---|
| `schemas/*.schema.json` | JSON Schema (draft 2020-12) for every shared shape |
| `fixtures/*.json` | Canonical demo data. Every module builds and tests against these |
| `openapi.yaml` | HTTP API v1 (#8) |
| `scene/` | 3D playback interface (#9, protocol §8) |

## Schemas

| Schema | Spec | Used by |
|---|---|---|
| `common` | — | shared `$defs`: ids, `vec3`, enums, `intervention`, `scenario`, `groundMotion`, `modelRun` |
| `object` | §7.1 | twin objects |
| `room-session` | §7.2 | the digital twin; `PUT /rooms/{sessionId}` |
| `room-analysis` | §7.4 | `POST /rooms/analyze` response |
| `object-asset` | §7.3 | `POST /objects/{objectId}/asset` response |
| `module-run-request` | §7.5, §7.7 | `POST /modules/{id}/run` and `/compare` request |
| `module-run-result` | §7.5 | `ModuleRunResult` (also `$defs/event`, `$defs/finding`) |
| `comparison-result` | §7.7 | `/compare` response: both runs + diff |
| `safety-module` | §6.1 | `simulation/modules/<id>/module.json`; `$defs/summary` for the hub |
| `module-list` | §7.3 | `GET /modules` response |
| `safety-analysis` | §7.6 | `SafetyAnalysis.v1`, `POST /agent/analyze` response |
| `agent-analyze-request`, `agent-ask-request`, `agent-answer` | §7.3, §5.7 | agent endpoints |
| `error` | §7 | error envelope for every non-2xx response |

## Conventions

- **Units:** meters, seconds, radians. `apiVersion` is always `"v1"`.
- **Room frame:** right-handed, **y up**. The origin is at the **center of the floor**.
  `x` spans the room `width` (−w/2 … +w/2) and `z` spans the room `length` (−l/2 … +l/2).
- **Object transform:** `position` is the center of the object's footprint at its
  **base** (y = bottom of the object, e.g. 0.5 for a TV on a 0.5 m stand). `rotation` is
  Euler XYZ in radians. In the object's local frame `width` runs along x, `height` along y
  and `depth` along z, and **local +z is the front** (the side it tips toward).
  For example, `rotation [0, -π/2, 0]` turns the front to face −x.
- **Openings:** `position` is the center of the opening's bottom edge on its wall.
- **Unknowns stay unknown:** `anchored: "unknown"`, `massKg: null`, `confidence: null`.
  Never fill them with guesses.
- **Source labels:**
  - model-derived data uses `source` = `live | cached | demo | fallback`
  - engine runs use `engine | deterministic_demo`
  - agent output uses `muse_glimmer | rule_fallback | demo`
  - `object.source` = `sam3 | sam31 | user | demo`. `sam3` is SAM 3 via fal.ai (ADR-0003);
    `sam31` stays for compatibility.
  - `modelRun.status` = `ok | degraded | mock | cached`. `cached` means real model output
    recorded earlier and replayed (e.g. a Glimmer analysis or SAM 3 / SAM 3D result for the
    demo room); the badge shows "cached". The `source` keeps the producing model
    (e.g. `muse_glimmer`).
  The app shows a badge for each.
- **Interventions** are counterfactual assumptions (`anchor_assumed`, …), not claims that
  a fix was installed. A recommendation's `actionType: "anchor"` maps to the intervention
  `anchor_assumed`; the other types map to the intervention of the same name.
- **Determinism:** the same room, module, scenario, seed, profile and interventions give
  the same `ModuleRunResult`.
- **Sources:** `sourceRefs` may only use ids from the backend's verified source library.
  The fixture source `src_afad_home_preparedness` is a **placeholder**: its title and URL
  must be verified before the demo.

## Fixtures (demo room, spec §13)

| Fixture | Schema |
|---|---|
| `demo-room.json` | `room-session`: 4 × 5 × 2.7 m living room, 7 objects, door + window |
| `room-analysis.demo.json` | `room-analysis` with `source: "demo"` |
| `modules.json` | `module-list`: earthquake `available`, the others `coming_soon` |
| `earthquake.run-request.json` | `module-run-request`: moderate training shake, seed 42 |
| `earthquake.run.json` | `module-run-result`: baseline run |
| `earthquake.compare.json` | `comparison-result`: baseline vs. `anchor_assumed` on the bookshelf |
| `earthquake.analysis.json` | `safety-analysis` with `source: "demo"` |
| `reconstruction-job.running.json` | `reconstruction-job` mid-run: boxes only, `result: null` |
| `reconstruction-job.done.json` | `reconstruction-job` done: the demo room with `source: "sam3"` objects and `sam3d` assets, `modelRun.status: "cached"` |

The demo story: the bookshelf `obj_01` stands against the right wall next to `door_01`.
In the moderate shake the TV `obj_03` falls from its stand (2.03 s), the bookshelf
**tips** (2.36 s), and its top lands across the door approach, so `door_01` is
**path_obstructed** (2.80 s). The dresser `obj_06` wobbles (3.04 s). With `anchor_assumed`
on `obj_01` the exit stays clear.

`earthquake.run.json` and both runs in `earthquake.compare.json` equal the output of the
`physics_shake` v0 engine (`simulation/`, PR #24) on `demo-room.json`; only `runId` and
`source: "deterministic_demo"` are fixture values. If the engine changes, its PR updates
these fixtures through a contract PR.

## Canonical demo room: `fixtures/demo-v2/` (#80, ADR-0006)

**The app's demo room is `fixtures/demo-v2/`.** Use these files directly; they aren't copied
elsewhere. It's the human's bedroom from one 1× photo (view B, the desk side): SAM 3.1 + SAM 3D,
metric scale (ADR-0005), MuJoCo runs on the **Strong** training shake.

| File | Schema | Use |
|---|---|---|
| `room-session.json` | `room-session` | the twin (`useDemo`, offline mock); 10 objects + `door_01` |
| `earthquake.run-request.strong.{baseline,anchor-bookshelf,fixed}.json` | `module-run-request` | the three demo requests |
| `earthquake.run.strong.{baseline,anchor-bookshelf,fixed}.json` | `module-run-result` | `physics_mujoco` runs (served as `cached_run`) |
| `earthquake.compare.strong.{anchor-bookshelf,fixed}.json` | `comparison-result` | before/after for "Try this fix" |
| `<runId>.poses.json` | `scene/poses` | playback for each run (`playback.keyframesUrl`) |
| `glb/obj_*.glb` + `SHA256SUMS` | — | the meshes (asset ids = content hashes) |

**The story (engine output):** the bookshelf `obj_01` **tips** (verifier **agree**), and with the
skateboard falling from it, `door_01` is **blocked**. Anchoring the bookshelf keeps the door clear;
with all fixes only low-severity events are left.

The older sets stay for tests: `demo-room.json` (synthetic), `scanned-room/` and `demo35/`
(the earlier ultra-wide photo).

## Spec v3 twin (v1.2, #49, ADR-0004)

All additions are optional; v1 / v1.1 objects stay valid.

- **`Object`:** `mask` (`url` or `rle`, `score`, `source`; never the photo), `collision`
  (`method: coacd | box`, `hulls`, `url`) and, on `asset` (the spec's `mesh`), `metricScale`
  and `triangles`. `asset.kind: primitive` is the spec's `primitive_fallback`.
- **`physics`:** `massSource` (`glimmer_estimate | user_confirmed | demo`), `massUncertainty`
  (relative), `comHeightM` (null = box centre), `contents` (≤ 80 characters, displayed
  escaped), `inertiaFrom`, `friction`. `dimensionsM.source` adds `glimmer_estimate`.
  `attributes` stays open; the backend writes `material` and `estimateSource`
  (`glimmer | fallback`) there.
- **Never overwrite `user_confirmed`** values with estimates (spec §8).
- **Mesh scale (viewer):** the viewer fits each GLB's bounding box to the object's current
  `dimensionsM` (the GLB is in the object frame: metres, base-footprint origin, +z front),
  so a size the user edits shows without re-serving the mesh. `metricScale` is
  informational for the viewer; physics prep uses it.
- **URLs:** `asset.url`, `keyframesUrl` and `meshesUrl` may be relative. Resolve them
  against the API base URL.
- **Room analysis:** optional `modelRuns[]` (e.g. `sam3-adapter`, `glimmer-attributes`);
  `modelRun` stays the detection run.
- **`GET /rooms/{sessionId}/assets`** returns `room-assets` (`fixtures/room-assets.demo.json`);
  `PUT /rooms/{sessionId}` documents confirmation and physics prep.
- `demo-room.json` now carries demo masses, contents and friction (`massSource: demo`).
  `physics_shake` reads only `anchored`, so the run fixtures are unchanged.

## Spec v3 run (v1.3, #50, ADR-0004)

All additions are optional, so the `physics_shake` fixtures above stay valid.

| Fixture | Schema |
|---|---|
| `earthquake.run-request.mujoco.json` | `module-run-request` with `scenario.motion` (0.5 g, 0.75 Hz, 40°, seed 42) next to `groundMotion` |
| `earthquake.run.mujoco.json` | `module-run-result` shaped like a `physics_mujoco` run: `collide`, `verification[]`, `poses.v2` playback |
| `earthquake.compare.mujoco.json` | `comparison-result`: the same run vs. `anchor_assumed` on the bookshelf |

- **Engine:** `physics_mujoco` is the v3 engine; `physics_shake` stays as the labelled
  fallback. The app shows which engine ran.
- **Scenario motion:** `scenario.motion` drives `physics_mujoco` (`synthetic_floor` with
  `peakFloorAccelG`: Light 0.2 g, Moderate 0.5 g, Strong 0.8 g; `recorded_ground` with an
  AFAD TADAS `record`, P1). `groundMotion` keeps driving `physics_shake`. A request can carry
  both, so the fallback engine runs the same scenario.
- **Events:** `collide` (`targetId` = the other object) and `on_bed` (`targetId` = the bed
  object) join `wobble / slide / tip / fall / path_obstructed`.
- **`verification[]`:** one entry per object the independent verifier checked (spec §10):
  engine vs. analytic `tip` / `no_tip`, `massSensitivity` (`stable`, `flips_at_-20%`,
  `flips_at_+20%`, `flips_both`, `not_run`) and `status` (`agree`, `uncertain`,
  `not_checked`). The status can only lower confidence. `note` is short user-facing text.
  Agent observations copy the status into `verification` and must not upgrade it. The
  comparison lists status changes in `diff.verificationChanges`.
- **Playback:** `format` is `scene.v1` (parametric tracks) or `poses.v2` (60 fps poses,
  scene contract v2, #51). `meshesUrl` points to `rooms/{sessionId}/assets` (#49), relative
  to the API base.
- **Run source:** `cached_run` marks a run served from the cache (the demo room).

The numbers in the MuJoCo fixtures are **illustrative**. The verifier statuses are not
engine output, so #55 replaces them with real `physics_mujoco` output through a contract PR.

## Validating

Fixtures must validate against their schema (mapping above). Any draft 2020-12 validator
works, e.g. Python `jsonschema` with a `referencing` registry over `schemas/`, or
`check-jsonschema`. Backend and simulation tests validate their outputs against these
schemas. The validator package is approved per module through its task issue.

## Whole-room 3D (v1.1, ADR-0003)

- `POST /api/v1/rooms/{sessionId}/reconstruct` returns `202` + a `reconstruction-job`;
  poll `GET /api/v1/jobs/{jobId}`. While it runs, the app shows one box per object from
  the twin; when `status: done`, `result` is the twin with meshes.
- Each object with a mesh has `asset: {kind: "sam3d", url: "/api/v1/assets/<assetId>"}`.
  `GET /api/v1/assets/{assetId}` serves `model/gltf-binary`.
- **GLB frame:** every served GLB is already in the **object frame**: origin at the
  base-footprint centre, y up, local +z = front, metres (normalized by the simulation
  pipeline, #32). The app places it with the object's `transform` only, like a box, so
  `contracts/scene/` playback applies unchanged. There is no mesh-transform field.
- **Budget per GLB:** <= 20k triangles, textures <= 1024 x 1024, <= 2 MB.
- Cost rules: fal calls only from Computer 1, cached by image hash; tests use these fixtures.
- **Photo retention:** The photo from `POST /rooms/analyze` is held in backend memory for that session only, never written to disk or logs, and dropped when the job finishes or the session ends. It is sent to fal.ai (the provider) for SAM 3 / SAM 3D. Results are cached by image hash (the hash and the GLBs, not the photo). With no photo in memory (e.g. after a backend restart)
  `/reconstruct` returns `422` and the app offers the demo room.
- `asset.url` is a path relative to the API base (`/api/v1/assets/<id>`); the app prefixes
  its base URL.
