# ADR-0004: Spec v3, MuJoCo physics, independent verifier and WebView 3D viewer

- **Status:** Proposed (final once a human approves and this PR is merged)
- **Date:** 2026-12-05
- **Deciders:** human (Ufuk, Computer 2) on behalf of the team, who wrote spec v3; to be reviewed by the leader
- **Amends:** [ADR-0001](0001-stack-and-module-ownership.md) §1 (3D view row), §2 and §3 (engine and role mapping); replaces spec v2.0 with spec v3.0
- **Keeps:** [ADR-0002](0002-local-glimmer-and-demo-deployment.md) (self-hosted Glimmer on Computer 1) and [ADR-0003](0003-whole-room-3d-via-fal.md) (SAM 3 + SAM 3D Objects via fal.ai, whole room)

## Context

The team rewrote the specification, roadmap and team guide as **v3** (pipeline
**SAM 3.1 → SAM 3D Objects → MuJoCo physics → Muse Glimmer**). Compared with v2 it adds:

- a real rigid-body engine (**MuJoCo** shake table) instead of the simplified synthetic shake;
- **physics prep**: metric scaling of SAM 3D meshes, CoACD collision hulls, mass and inertia, one MJCF scene per room;
- an **independent verifier** (Housner rocking-block model + ±20% mass sensitivity) that marks findings `agree` or `uncertain`;
- **Glimmer attribute estimation** (size, material, mass, contents, visible anchoring) and a confirm-objects screen;
- a **three.js page inside `react-native-webview`** as the 3D view, playing SAM 3D glTF meshes with 60 fps pose keyframes;
- new events (`collide`, `on_bed`), scenario motion in floor acceleration (g), and an optional recorded AFAD ground motion (P1).

v3 was written for three people (A/B/C) and a different folder layout (`app/`, `modules/`,
`shared/contracts/`, `demo/`). It also leaves open where SAM 3D runs, which ADR-0003
already settled.

State of `main` when this ADR was written (f3ac50e): contracts v1 and scene.v1 (#21, #22,
#25), `physics_shake` v0 (#24), layout fix (#40), earthquake module (#41), playback
keyframes (#43), fal pipeline with GLB normalization (#39), fixture-backed API v1 (#44),
Expo scaffold (#23). The R3F device spike (#38: `three`, `@react-three/fiber`, `expo-gl`,
room + shake playback) is leader-approved but not yet merged.

## Decision

1. **Spec v3 is the source of truth**, applied through ADR-0001 (folders), ADR-0002
   (Glimmer) and ADR-0003 (fal.ai SAM 3 / SAM 3D). The spec files carry a short note that
   says so. **No code moves**: the existing folders stay.
2. **Physics engine: MuJoCo** (Python bindings) inside `simulation/`, exposed as engine
   `physics_mujoco`. Engines stay deterministic and seeded and never call AI.
   `physics_shake` stays as a **labelled fallback** engine. If `physics_mujoco` has not
   passed the box test (`tan(α) · g`) and run the demo room by **Checkpoint #2 (20:00, scope
   lock)**, the demo uses `physics_shake` and MuJoCo moves to the roadmap slide.
3. **Physics prep and verifier live in `simulation/`**, next to the fal pipeline and layout
   fix that ADR-0003 already placed there: scaling to user-confirmed sizes, CoACD hulls,
   mass and inertia, MJCF builder, the rocking-block verifier and mass sensitivity. The
   verifier can only lower confidence.
4. **3D view: three.js in `react-native-webview`**, in `frontend/` (e.g. `frontend/viewer/`).
   This replaces `@react-three/fiber/native` + `expo-gl` from ADR-0001. three.js is
   bundled with the app, not loaded from a CDN, so the demo works offline. **Human
   decision:** the R3F spike (#38) merges anyway and stays the labelled 3D fallback until
   the WebView viewer passes its device test (glTF + pose playback on the demo phone);
   only then are `@react-three/fiber` and `expo-gl` removed. Its motion and controller
   maths are reused in the viewer.
5. **Glimmer attribute estimation** is a backend adapter on Computer 1 (ADR-0002),
   schema-validated, with cached or fixture estimates as the labelled fallback.
6. **Contracts first.** The leader opens `type:contract` issues for the v3 fields:
   `Object` (`mask`, `mesh`, `collision`, `physics`), `ModuleRunResult.verification[]`,
   the new events, `scenario.motion`, `GET /rooms/{sessionId}/assets`, and the scene
   contract for 60 fps poses. Existing v1 / scene.v1 contracts stay valid until those PRs
   merge.
7. **Role mapping for v3 work** (replaces the A/B/C split for agents). Since 2026-12-05 10:00
   there is one backend-worker, on Computer 1; the leader and frontend-worker run on
   Computer 2 (topology change tracked by the leader):

   | v3 work | Role | Folder |
   |---|---|---|
   | fal.ai SAM 3 / SAM 3D adapter (calls, key, cache, jobs) | backend-worker | `backend/` |
   | Glimmer attribute estimator, agent runtime and tools | backend-worker | `backend/` |
   | API v1 additions (assets, verification in runs, compare, caching), module loader, prompts and copy, source library | backend-worker | `backend/` |
   | SAM pipeline, GLB normalization, layout fix (ADR-0003) | simulation-worker | `simulation/` |
   | Physics prep, MuJoCo engine, scenarios, interventions (anchor = weld), pose export, verifier | simulation-worker | `simulation/` |
   | `child_safety` module on `static_rules` | simulation-worker | `simulation/modules/child_safety/` |
   | Screens, confirm-objects screen, three.js WebView viewer, playback, before/after, badges | frontend-worker | `frontend/` |
   | Contracts, fixtures, docs, README (incl. physics validation) | leader | `contracts/`, `docs/` |
   | Deck, demo script, rehearsal | humans | |

8. **Dependencies approved with this ADR** (protocol §7), each pinned in its module's own
   lockfile; the task issue confirms version and licence before install:
   - `simulation/`: `mujoco`, `coacd`, `trimesh`;
   - `frontend/`: `react-native-webview`, `three`.

   Anything else still needs its own issue.

## Alternatives considered

- **Keep `physics_shake` only.** Rejected: realistic physics plus independent verification
  is the core claim of v3. Kept as the fallback.
- **Adopt the v3 folder layout.** Rejected by the human: the code, agent definitions and
  worktrees already use role folders (same reasons as ADR-0001).
- **Re-open the SAM 3D provider** (Meta Model API or a Hugging Face checkpoint, as v3
  suggests). Rejected: ADR-0003 found no hosted Meta endpoint and no team GPU with enough
  VRAM; fal.ai works and is merged (#39).
- **`@react-three/fiber/native` + `expo-gl`.** Replaced by the WebView viewer that v3
  specifies. The working spike (#38) is kept as the fallback until the viewer is proven
  on the device, so the switch carries no demo risk.

## Consequences

- New work for every worker; the leader re-plans issues against this ADR (tracking issue
  linked from the PR).
- Checkpoint #1 (11:00) shows the current state (fal pipeline + `physics_shake`); MuJoCo
  starts with the box test.
- The demo runs MuJoCo and the backend on Computer 1 (Windows); development of the engine
  happens on Computer 3 (Apple M2). Wheels for both platforms are checked in the first
  task. Every demo run is cached, so the stage needs no live physics.
- `.env.example` is unchanged by this ADR (`GLIMMER_BASE_URL`, `GLIMMER_MODEL`, `FAL_KEY`).
