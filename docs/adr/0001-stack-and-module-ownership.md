# ADR-0001: Stack and module ownership for SafeTwin AI

- **Status:** Proposed (final once a human approves and this PR is merged)
- **Date:** 2026-12-05
- **Deciders:** leader, human (repo owner)
- **Source:** [`docs/spec/SafeTwin-AI-Project-Specification.md`](../spec/SafeTwin-AI-Project-Specification.md) v2.0, §6, §7, §16

## Context

The specification (merged in #5) is the source of truth for scope, stack and contracts. It
changes the product from a web map app to **SafeTwin AI**, a mobile home-safety app:
scan a room → user-confirmed digital twin → on-device 3D → safety modules (Earthquake P0)
→ AI agent recommendations → fix and compare.

The spec assigns work to three people (A/B/C) and proposes the folders `app/`, `backend/`,
`modules/`, `shared/contracts/` and `demo/`. Our team runs four agent roles, and each
role owns one top-level folder (protocol §5) so that three workers can push in parallel
without conflicts. This ADR maps the spec onto those roles.

## Decision

### 1. Stack (spec §6)

| Layer | Choice | Folder |
|---|---|---|
| Mobile app | Expo + React Native + TypeScript (iOS + Android; Expo web only as backup) | `frontend/` |
| 3D view | `@react-three/fiber/native` + `expo-gl` (Three.js); keyframed playback of backend-computed events | `frontend/` |
| API | Python + FastAPI, API version `v1` under `/api/v1` | `backend/` |
| Engines, modules, SAM pipelines | Python library, no HTTP server, imported by the backend | `simulation/` |
| Data | In-memory session store for the MVP (no database, no auth) | `backend/` |
| Contracts | JSON Schema (draft 2020-12) + OpenAPI 3.1 + JSON fixtures | `contracts/` |

There is no web map, no map library and no geo-referencing. The twin is **room-scale**:
meters, one room, a list of objects.

### 2. Mapping spec folders to our folders

| Spec path | Our path | Owner |
|---|---|---|
| `app/` (screens, components, `src/api` client, `src/scene`, `src/simulation` playback, `assets/demo`) | `frontend/` | frontend-worker |
| `backend/` API, `adapters/`, `agent/`, `loader/`, `sources/`, session store | `backend/` | backend-worker |
| `backend/engines/` (`physics_shake`, `static_rules`) | `simulation/` | simulation-worker |
| `modules/<id>/` (`module.json`, scenarios, rules) | `simulation/modules/<id>/` | simulation-worker |
| SAM 3.1 / SAM 3D pipelines (provider output → `Object[]`, mesh → GLB) | `simulation/` | simulation-worker |
| `shared/contracts/` | `contracts/` (schemas, OpenAPI) | leader, reviewed by affected owners |
| playback keyframes / scene interface | `contracts/scene/` | leader; drafted by simulation, reviewed by frontend (protocol §8) |
| `demo/` fixtures and cached outputs | `contracts/fixtures/` (canonical); the app bundles a copy under `frontend/assets/demo/` | leader |
| `docs/`, README, LICENSE, `.env.example` | root and `docs/` | leader |

### 3. Responsibilities by role (spec §6 module boundaries)

- **frontend-worker: app and 3D.** All screens (spec §5), navigation, camera/gallery,
  the `SafeTwinApi` client with `Mock` and `Http` implementations, the on-device 3D room,
  hazard markers, keyframed playback and before/after view, source badges. The app knows
  nothing about providers, keys or prompts; it talks only to API v1.
- **backend-worker: API, model adapters, module loader.** The FastAPI app implementing
  `contracts/openapi.yaml`. It also owns:
  - the model adapters: provider clients, keys, timeouts, retries and labelled fallback for
    Muse Glimmer, SAM 3.1 and SAM 3D;
  - the Glimmer agent runtime with allowlisted tools and schema validation;
  - the rule-based fallback and the verified source library;
  - the module loader (discovers and validates `simulation/modules/*/module.json`);
  - the session store.
- **simulation-worker: engines, earthquake module, SAM pipelines.** Deterministic, seeded
  engines (`physics_shake` first) returning `ModuleRunResult`. It also owns:
  - the `earthquake` module definition;
  - the SAM 3.1 pipeline (raw provider output → `Object[]` with confidence) and the SAM 3D
    pipeline (mesh → GLB asset with scale);
  - the playback keyframes.
  Engines never call AI, and the library never reads keys.
- **leader**: contracts, fixtures, ADRs, docs, README, LICENSE, `.env.example`, reviews.

### 4. Model usage (spec §8, §9)

Muse Glimmer, SAM 3.1 and SAM 3D are in scope **behind adapters with labelled fallbacks**
(`live | cached | demo | fallback`). The P0 flow must complete with every model unreachable
(spec §3 success criteria). Access, quotas, latency and output formats are verified by
`type:spike` issues first. A follow-up ADR records what was verified. Until then, adapters
are built mock-first against the contract fixtures.

### 5. Dependencies

Each module keeps its own manifest and lockfile (`frontend/package.json`,
`backend/pyproject.toml`, `simulation/pyproject.toml`). The packages named in an approved
task issue are approved with it. Anything else needs a new issue.

## Alternatives considered

- **Adopt the spec's folder layout literally** (`app/`, `modules/`, `shared/contracts/`,
  `demo/`). Rejected for now: `backend/` would be shared by two owners (engines inside
  it), and the agent definitions, onboarding and worktrees already use role folders.
  We can rename after the hackathon.
- **Node backend** (spec allows "FastAPI (or Node)"). Rejected: the engines and SAM
  pipelines are Python, and the backend imports them directly.
- **On-device physics (cannon-es)**. Deferred: spec §6 allows it only if a device spike is
  stable; keyframed playback of engine results is the baseline.

## Consequences

- Workers build in parallel against `contracts/` fixtures from the start; integration is
  `MockSafeTwinApi` → `HttpSafeTwinApi` with the same shapes.
- `backend/` depends on `simulation/` as a local Python package (path dependency); the
  simulation public interface is documented and changes through a `type:contract` issue.
- Adding a hazard module = a new folder under `simulation/modules/` plus fixtures in
  `contracts/fixtures/`; the app and backend do not change.
