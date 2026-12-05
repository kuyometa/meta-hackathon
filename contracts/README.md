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

The demo story: the bookshelf `obj_01` stands against the right wall next to `door_01`.
In the moderate shake the TV `obj_03` falls from its stand (2.03 s), the bookshelf
**tips** (2.36 s), and its top lands across the door approach, so `door_01` is
**path_obstructed** (2.80 s). The dresser `obj_06` wobbles (3.04 s). With `anchor_assumed`
on `obj_01` the exit stays clear.

`earthquake.run.json` and both runs in `earthquake.compare.json` equal the output of the
`physics_shake` v0 engine (`simulation/`, PR #24) on `demo-room.json`; only `runId` and
`source: "deterministic_demo"` are fixture values. If the engine changes, its PR updates
these fixtures through a contract PR.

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
