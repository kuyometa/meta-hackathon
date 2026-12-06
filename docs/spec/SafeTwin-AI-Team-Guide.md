# SafeTwin AI: 3-Person Team and Git Guide

> A short, practical working agreement. For product requirements see the [Project Specification](SafeTwin-AI-Project-Specification.md); for phases and priorities see the [Roadmap](roadmap.md).
>
> **Case:** A2: Health & Wellbeing · **Format:** Mobile app (Expo / React Native, iOS + Android) · **Pipeline:** SAM 3.1 → SAM 3D Objects → MuJoCo physics → Muse Glimmer · **Architecture:** shared core + pluggable Safety Modules

> **In this repo ([ADR-0004](../adr/0004-spec-v3-mujoco-pipeline.md)):** folders and owners follow ADR-0001 and ADR-0004 (`app/` → `frontend/`, `modules/` → `simulation/modules/`, `shared/contracts/` and `demo/` → `contracts/`). Perception and 3D run as **SAM 3 + SAM 3D Objects via fal.ai** from Computer 1 ([ADR-0003](../adr/0003-whole-room-3d-via-fal.md)); read "SAM 3.1" below as SAM 3 via fal.ai. Glimmer is self-hosted on Computer 1 ([ADR-0002](../adr/0002-local-glimmer-and-demo-deployment.md)).
>
> This guide describes three people (A/B/C). Our team runs it as four agent roles; the mapping of A/B/C work to roles and folders is in ADR-0004. For agents, `CLAUDE.md` and `docs/agent-protocol.md` win where they differ from this guide (branches, reviews, merges).

## 1. Three roles and ownership

| Role | Main responsibility | Owned areas | Integration output |
|---|---|---|---|
| **Person A: Perception, 3D & backend (integration lead)** | SAM 3.1 and SAM 3D adapters, mesh scaling, CoACD collision hulls, demo caches, API skeleton and contracts, Glimmer adapter and agent runtime, fallback | `backend/perception/`, `backend/reconstruction/`, `backend/agent/`, `backend/api/`, `shared/contracts/`, `demo/meshes/`, `.env.example`, README technical sections | Valid `Room` with metric-scaled glTF meshes and collision hulls per object; live/cached/demo/fallback labels |
| **Person B: Physics & simulation** | MuJoCo scene builder (MJCF), shake table and scenarios, interventions (anchor = weld), independent verifier, pose export, 3D viewer playback, before/after | `backend/physics/`, `backend/verifier/`, `modules/earthquake/`, `app/viewer/` (three.js page), `demo/runs/` | Seeded, repeatable MuJoCo runs; `SimulationResult` with events, verification status and playback keyframes; smooth playback on the demo phone |
| **Person C: Product / UX / pitch / QA** | App flow and screens, object confirmation screen, Glimmer prompts and copy, Child Safety rules, source library, demo script, deck, submission checks | `app/src/screens/`, `app/src/components/`, `backend/agent/prompts/`, `modules/child_safety/`, `backend/sources/`, `docs/`, pitch files | Working end-to-end flow on the phone, Child Safety module, 5-minute pitch, rehearsal and checklist |

**Shared work:** The API contract, the `Object` schema (mesh, collision, mass, verification fields) and the `SafetyModule` contract are agreed together in the first 30 minutes. Each person works inside their own folders. Person C helps with app screens if the module work is small; Person B helps with device testing of the viewer.

## 2. First 30 minutes: lock these in together

1. Case: **A2: Health & Wellbeing**.
2. Format: Expo / React Native app; 3D view = three.js page inside `react-native-webview`; which phone(s) are used for the demo; screen mirroring method.
3. **Where SAM 3D runs** (decided: fal.ai from Computer 1, ADR-0003) and where MuJoCo runs (the `simulation/` library, imported by the backend on Computer 1, ADR-0004).
4. MVP: demo room photo, SAM 3.1 + SAM 3D (cached), MuJoCo earthquake, one fix, re-run, verifier badge; Child Safety module as the first stretch goal.
5. Repo structure and stack.
6. Shared schemas: `Room`, `Object`, `SafetyModule`, `SimulationResult`, `SafetyAnalysis`, `ComparisonResult` (specification §6.1 and §7).
7. Source labels: `live`, `cached`, `demo`, `fallback`; mesh source: `sam3d`, `sam3d_cached`, `primitive_fallback`; verification: `agree`, `uncertain`, `not_checked`.
8. Branch protection, PR rules and who merges.
9. Who holds API keys in backend secrets (never in the app bundle).

Do not start parallel coding until schema and folder owners are clear. A simple JSON fixture plus one cached glTF is the first integration point.

## 3. Repo layout

```text
safe-twin-ai/
  app/                       # Expo / React Native
    src/screens/             # Home, Photo, Confirm objects, Module hub, Results, Agent, Reports (Person C)
    src/components/          # shared UI, badges, recommendation cards (Person C)
    src/api/                 # SafeTwinApi client: Mock + Http (Person A defines, all use)
    viewer/                  # three.js page loaded in the WebView: glTF meshes + pose playback (Person B)
    assets/demo/             # bundled demo room meshes & cached runs for offline demo
  backend/                   # FastAPI
    api/                     # routes, validation (A)
    perception/              # SAM 3.1 adapter (A)
    reconstruction/          # SAM 3D Objects adapter, metric scaling, CoACD hulls (A)
    physics/                 # MJCF scene builder, shake table, scenarios, interventions, pose export (B)
    verifier/                # analytic rocking-block check, mass sensitivity (B)
    agent/                   # Glimmer adapter, runtime, tools (A); prompts/ (C)
    engines/static_rules/    # rule engine for child / elderly (A/C)
    loader/                  # module loader & validation (A)
    sources/                 # verified source library (C)
  modules/
    earthquake/              # module.json, scenarios, interventions, prompt (B)
    child_safety/            # module.json, rules, prompt (C)
  shared/contracts/          # JSON schemas + TS/Pydantic types (all; owner A)
  demo/                      # demo photo, SAM 3.1 masks, SAM 3D meshes, cached MuJoCo runs
  docs/                      # spec, team guide, roadmap, model-usage, physics-validation
  README.md
  LICENSE
  .env.example
```

Person A creates the backend skeleton and runs SAM 3.1 + SAM 3D on the demo photo first; Person B gets the MuJoCo box test and the WebView glTF playback running first; Person C creates the Expo skeleton and navigation. Large shared files are not edited by several people at once.

## 4. Adding a Safety Module (the scalability rule)

A new hazard type is a new folder in `modules/`; nothing else should need to change.

1. Create `modules/<id>/module.json` following the `SafetyModule` contract (profile inputs, rules, engine, interventions, agent prompt id, tool subset, sources, disclaimer).
2. Reuse an existing engine (`physics_mujoco`, `static_rules`, `reach_and_path`). Add a new engine only if the module truly needs new behaviour, and agree on it with Person A.
3. Add a fixture `demo/<id>.run.json` and `demo/<id>.analysis.json` so the app can render it offline.
4. Add source entries to `backend/sources/`.
5. The module appears in the Module hub automatically; results render through the shared components.

If adding a module requires changing perception, reconstruction, the twin schema or the 3D viewer, stop and discuss it: the contract probably needs a small, shared extension (e.g. a new `attributes` key) rather than a module-specific hack.

## 5. Working and merging with Git

### Branch rules

- `main`: always installable and demoable; direct pushes disabled if possible.
- One short branch per task: `feat/sam3d-adapter`, `feat/mjcf-builder`, `feat/verifier`, `feat/confirm-screen`, `feat/agent-tools`, `feat/child-module`.
- Commit often with clear messages (`feat: weld anchoring for interventions`).
- Keep branches current: `git fetch origin`, then `git rebase origin/main` (or the single method the team chooses). Don't mix merge and rebase in one PR.
- Small PRs: what changed, how to run it, a screenshot/screen recording or sample payload, known limitations.
- Integration lead reviews; owner demos quickly (on the phone for UI/3D changes); then merge.
- After a merge, everyone updates `main` and deletes finished branches.
- Large binary files (meshes, textures, runs) go in `demo/` via Git LFS or a release asset; never commit model checkpoints.

### Integration routine

5-minute stand-up every 30–45 minutes:

1. What is the latest end-to-end state **on the phone**?
2. What is the next integration milestone?
3. Which contract or file change is blocking someone?
4. If a model/GPU/API fails, which cached mesh or run do we continue with?

A module is "done" only when it is merged into `main` and reachable from the app's Module hub. Code that works only on a local branch or only in a simulator doesn't count.

### Conflict resolution

- Changing `shared/contracts/` or the `SafetyModule` contract: tell the other two first and update fixtures in the same PR.
- Conflicts in one file: the file owner proposes the resolution; the integration lead verifies behaviour.
- Never accept automatic conflict resolution blindly; after resolving, run the app on the phone and walk the critical flow.
- Never commit `.env`, keys, build output (`.expo/`, `android/build`, `ios/build`), checkpoints or personal photos.
- If a PR breaks the main flow, fix or revert immediately.

## 6. Concurrent integration: mock-first

1. Person A defines `demo/demo-room.json` (objects with `mesh.url` pointing to cached SAM 3D glTF files) and `demo/earthquake.analysis.json` per the contract.
2. Person B builds the MJCF scene and the viewer on these files and exports `demo/runs/<scenario>_<interventions>.json` (pose keyframes + events + verification) for every scenario and fix shown in the demo.
3. Person C builds Photo → Confirm objects → Module hub → Results on these files, and the Child Safety fixtures.
4. First integration: the app reads bundled fixtures; when the backend is ready, the same client methods call the API.
5. If real model output doesn't match the contract, the backend adapter converts it; other modules' fields don't change.

Client surface:

```ts
interface SafeTwinApi {
  analyzeRoom(input: AnalyzeRoomInput): Promise<RoomAnalysis>;          // SAM 3.1 masks + Glimmer attributes
  reconstructObjects(input: ReconstructInput): Promise<Room>;           // SAM 3D meshes, scaling, collision hulls
  saveTwin(input: SaveTwinInput): Promise<Room>;                        // user-confirmed sizes, mass, contents
  listModules(): Promise<SafetyModuleSummary[]>;
  runModule(moduleId: string, input: RunModuleInput): Promise<ModuleRunResult>;   // MuJoCo / rules + verifier
  compare(moduleId: string, input: CompareInput): Promise<ComparisonResult>;
  getAgentAnalysis(input: AgentAnalysisInput): Promise<SafetyAnalysis>;
  askAgent(input: AskAgentInput): Promise<AgentAnswer>;
}
```

`MockSafeTwinApi` and `HttpSafeTwinApi` return the same shapes. Mode is chosen via `EXPO_PUBLIC_API_MODE` or an in-app dev toggle, and the source badge is always visible.

## 7. Checkpoint schedule

Official checkpoints are fixed; the rest are internal targets.

| Time / checkpoint | Must be demonstrable | Decision |
|---|---|---|
| Start + 1–2 hours | SAM 3D running somewhere with time per object known; SAM 3.1 masks on the demo photo; MuJoCo box tips near `tan(α) · g`; WebView plays a glTF on the phone; Glimmer call works | SAM 3D unreachable → find GPU/API now, primitives only as labelled fallback; WebView slow → lower-poly meshes |
| First 6 hours | On the phone: demo room with SAM 3D meshes → one MuJoCo earthquake run played back → results | Stop adding features; finish the chain |
| **Dec 5 11:00–12:00 Checkpoint #1** | Photo → SAM 3.1 → SAM 3D → MuJoCo → phone, end to end on at least the demo room; issues list | Prepare 3 concrete questions for mentoring |
| **Dec 5 14:30–18:00 Mentoring** | Technical, A2 fit, business model and pitch feedback | Pick only high-impact fixes |
| **Dec 5 20:00–21:00 Checkpoint #2** | Glimmer attributes + agent tools live (else labelled fallback); verifier badges; fix + before/after; Child Safety if ready | Scope lock lifted by the human (Dec 6): Child Safety and a minimal Accessibility module may be added, see [module-inputs.md](module-inputs.md); earthquake must not regress |
| **Dec 6 10:00–13:00 Final Checkpoint** | Freeze, every demo run cached, public repo, README + license, deck, stable build on the demo phone | After 13:00 only rehearsal and critical fixes |
| Dec 6 13:00–14:00 Rehearsal | Single speaker, 5-min pitch with live phone demo, Q&A prep | Mirroring, battery, backup video check |

## 8. Demo/pitch division of work

- One **speaker** delivers the 5-minute pitch; one person drives the phone; one supports technical Q&A.
- Pitch order: problem (health/injury) → solution → live demo → AI/model contribution (SAM 3.1, SAM 3D, Glimmer) → physics and verification → module platform ("one scan, endless scenarios") → users & business model → roadmap.
- Live demo ≤ 90–120 seconds.
- If a model isn't live, say so: "these meshes were generated earlier by SAM 3D" / "this part runs on rule fallback".
- No unsourced statistics or market sizes; present a first customer segment and a pilot plan.

## 9. Pre-submission checklist

### Product
- [ ] Native mobile app runs on the demo phone (not a website/landing page).
- [ ] Demo room flow works with the network off (cached meshes and runs).
- [ ] Object confirmation, earthquake run, verifier badge, recommendations, fix and before/after complete.
- [ ] Earthquake runs through the module system; Child Safety module available or shown as "coming soon".
- [ ] Source badges, mesh-source labels and disclaimers visible; no medical/structural claims.

### Repo
- [ ] Public GitHub repo with full source and an open license.
- [ ] README: project, A2 fit, how to run (app + backend + SAM 3D setup), architecture, module system, **Model Usage**, physics validation (box test + verifier).
- [ ] `.env.example` present, no real keys; no keys in the app bundle.
- [ ] Asset/model/source attributions included (SAM 3.1, SAM 3D, MuJoCo, CoACD, three.js, AFAD data if used).

### Pitch & demo
- [ ] 8–15 slides; cover says **A2: Health & Wellbeing**.
- [ ] Business model, target users, competition included.
- [ ] Live demo rehearsed at least three times on the presentation phone and network.
- [ ] Screen mirroring tested; charger and hotspot ready; Do Not Disturb on.
- [ ] Backup demo video ready.

---

## 10. Team agreement summary

**Person A owns perception, SAM 3D reconstruction, the backend and the Glimmer agent; Person B owns MuJoCo physics, the verifier and the on-phone playback; Person C owns the app flow, the confirmation screen, the Child Safety module and the pitch. We lock the shared contracts early, work mock-first with cached meshes and runs, merge small PRs every 30–45 minutes and only show what runs on the phone. New hazards are added as modules, not rewrites. The demo works without model access, and any fallback is clearly labelled.**
