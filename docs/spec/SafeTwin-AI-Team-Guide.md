# SafeTwin AI — 3-Person Team and Git Guide

> A short, practical working agreement. For product requirements see the [Project Specification](SafeTwin-AI-Project-Specification.md); for phases and priorities see the [Roadmap](roadmap.md).
>
> **Case:** A2: Health & Wellbeing · **Format:** Mobile app (Expo / React Native, iOS + Android) · **Architecture:** shared core + pluggable Safety Modules

## 1. Three roles and ownership

| Role | Main responsibility | Owned areas | Integration output |
|---|---|---|---|
| **Person A — Integration lead / backend / AI** | Backend skeleton, API contract, Glimmer agent runtime, SAM adapters, module loader, fallback | `backend/`, `shared/contracts/`, `.env.example`, README technical sections | Valid `Room`, `ModuleRunResult`, `SafetyAnalysis` JSON; live/cached/demo/fallback labels; modules loaded from `modules/` |
| **Person B — Mobile 3D / simulation** | On-device 3D view, simulation playback, earthquake engine, hazard markers, before/after | `app/src/scene/`, `app/src/simulation/`, `backend/engines/`, `modules/earthquake/`, demo assets | Smooth 3D on the demo phone; seeded, repeatable earthquake runs; comparison view |
| **Person C — Product / UX / pitch / QA** | App flow and screens, copy, Child Safety module rules, source library, demo script, deck, submission checks | `app/src/screens/`, `app/src/components/`, `modules/child_safety/`, `backend/sources/`, `docs/`, pitch files | Working end-to-end flow on the phone, Child Safety module, 5-minute pitch, rehearsal and checklist |

**Shared work:** The API contract and the `SafetyModule` contract are agreed together in the first 30 minutes. Each person works inside their own folders; the integration lead does not write the whole product alone. Person C helps with app screens if the module work is small; Person B helps with assets and device testing.

## 2. First 30 minutes: lock these in together

1. Case: **A2: Health & Wellbeing**.
2. Format: Expo / React Native app; which phone(s) are used for the demo; screen mirroring method.
3. MVP: one room, earthquake module, one fix, re-run; Child Safety module as the first stretch goal.
4. Repo structure and stack.
5. Shared schemas: `Room`, `Object`, `SafetyModule`, `ModuleRunResult`, `SafetyAnalysis`, `ComparisonResult` (specification §6.1 and §7).
6. Source labels: `live`, `cached`, `demo`, `fallback`.
7. Branch protection, PR rules and who merges.
8. Who holds API keys in backend secrets (never in the app bundle).

Do not start parallel coding until schema and folder owners are clear. A simple JSON fixture is the first integration point.

## 3. Repo layout

```text
safe-twin-ai/
  app/                       # Expo / React Native
    src/screens/             # Home, Scan, Twin editor, Module hub, Results, Agent, Reports (Person C)
    src/components/          # shared UI, badges, recommendation cards (Person C)
    src/scene/               # R3F native 3D room, markers (Person B)
    src/simulation/          # playback, before/after (Person B)
    src/api/                 # SafeTwinApi client: Mock + Http (Person A defines, all use)
    assets/demo/             # bundled demo room & results for offline demo
  backend/                   # FastAPI (Person A)
    adapters/                # glimmer, sam31, sam3d
    agent/                   # agent runtime, tools, prompts
    engines/                 # physics_shake (B), static_rules (A/C)
    loader/                  # module loader & validation
    sources/                 # verified source library (C)
  modules/
    earthquake/              # module.json, scenarios, rules, prompt (Person B)
    child_safety/            # module.json, rules, prompt (Person C)
  shared/contracts/          # JSON schemas + TS/Pydantic types (all; owner A)
  demo/                      # fixtures & cached model outputs
  docs/                      # spec, team guide, roadmap, model-usage
  README.md
  LICENSE
  .env.example
```

Person A creates the backend skeleton and run commands early; Person C creates the Expo skeleton and navigation; Person B gets the 3D view running on a real phone first. Large shared files are not edited by several people at once.

## 4. Adding a Safety Module (the scalability rule)

A new hazard type is a new folder in `modules/` — nothing else should need to change.

1. Create `modules/<id>/module.json` following the `SafetyModule` contract (profile inputs, rules, engine, interventions, agent prompt id, tool subset, sources, disclaimer).
2. Reuse an existing engine (`physics_shake`, `static_rules`, `reach_and_path`). Add a new engine only if the module truly needs new behaviour, and agree on it with Person A.
3. Add a fixture `demo/<id>.run.json` and `demo/<id>.analysis.json` so the app can render it offline.
4. Add source entries to `backend/sources/`.
5. The module appears in the Module hub automatically; results render through the shared components.

If adding a module requires changing scanning, the twin schema or the 3D viewer, stop and discuss it — the contract probably needs a small, shared extension (e.g. a new `attributes` key) rather than a module-specific hack.

## 5. Working and merging with Git

### Branch rules

- `main`: always installable and demoable; direct pushes disabled if possible.
- One short branch per task: `feat/twin-editor`, `feat/eq-engine`, `feat/child-module`, `feat/agent-tools`.
- Commit often with clear messages (`feat: add child safety reach rules`).
- Keep branches current: `git fetch origin`, then `git rebase origin/main` (or the single method the team chooses). Don't mix merge and rebase in one PR.
- Small PRs: what changed, how to run it, a screenshot/screen recording or sample payload, known limitations.
- Integration lead reviews; module owner demos quickly (on the phone for UI/3D changes); then merge.
- After a merge, everyone updates `main` and deletes finished branches.

### Integration routine

5-minute stand-up every 30–45 minutes:

1. What is the latest end-to-end state **on the phone**?
2. What is the next integration milestone?
3. Which contract or file change is blocking someone?
4. If a model/API fails, which fixture do we continue with?

A module is "done" only when it is merged into `main` and reachable from the app's Module hub. Code that works only on a local branch or only in a simulator doesn't count.

### Conflict resolution

- Changing `shared/contracts/` or the `SafetyModule` contract: tell the other two first and update fixtures in the same PR.
- Conflicts in one file: the file owner proposes the resolution; the integration lead verifies behaviour.
- Never accept automatic conflict resolution blindly; after resolving, run the app on the phone and walk the critical flow.
- Never commit `.env`, keys, build output (`.expo/`, `android/build`, `ios/build`), or personal photos.
- If a PR breaks the main flow, fix or revert immediately.

## 6. Concurrent integration: mock-first

1. Person A defines `demo/demo-room.json`, `demo/earthquake.run.json`, `demo/earthquake.analysis.json` per the contract.
2. Person B builds the 3D view and playback on these files.
3. Person C builds Scan → Twin editor → Module hub → Results on these files, and the Child Safety fixtures.
4. First integration: the app reads bundled fixtures; when the backend is ready, the same client methods call the API.
5. If real model output doesn't match the contract, the backend adapter converts it; other modules' fields don't change.

Client surface:

```ts
interface SafeTwinApi {
  analyzeRoom(input: AnalyzeRoomInput): Promise<RoomAnalysis>;
  saveTwin(input: SaveTwinInput): Promise<Room>;
  listModules(): Promise<SafetyModuleSummary[]>;
  runModule(moduleId: string, input: RunModuleInput): Promise<ModuleRunResult>;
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
| Start + 1 hour | Repo, Expo app opens on a phone, backend skeleton, shared contracts, model access attempt, 3D spike | No model access → mock-first; 3D unstable → keyframed playback |
| First 6 hours | On the phone: demo room → twin list → 3D room → one earthquake run → results (fixtures) | Stop adding features; finish the flow |
| **Dec 5 11:00–12:00 Checkpoint #1** | P0 flow on the phone; issues list | Prepare 3 concrete questions for mentoring |
| **Dec 5 14:30–18:00 Mentoring** | Technical, A2 fit, business model and pitch feedback | Pick only high-impact fixes |
| **Dec 5 20:00–21:00 Checkpoint #2** | Live AI if available (else labelled fallback); before/after; Child Safety module if ready | **Scope lock** — no new modules |
| **Dec 6 10:00–13:00 Final Checkpoint** | Freeze, public repo, README + license, deck, stable build on the demo phone | After 13:00 only rehearsal and critical fixes |
| Dec 6 13:00–14:00 Rehearsal | Single speaker, 5-min pitch with live phone demo, Q&A prep | Mirroring, battery, backup video check |

## 8. Demo/pitch division of work

- One **speaker** delivers the 5-minute pitch; one person drives the phone; one supports technical Q&A.
- Pitch order: problem (health/injury) → solution → live demo → AI/model contribution → module platform ("one scan, endless scenarios") → users & business model → roadmap.
- Live demo ≤ 90–120 seconds.
- If AI isn't live, say so: "this part runs on demo data / rule fallback".
- No unsourced statistics or market sizes; present a first customer segment and a pilot plan.

## 9. Pre-submission checklist

### Product
- [ ] Native mobile app runs on the demo phone (not a website/landing page).
- [ ] Demo room flow works with the network off.
- [ ] Twin confirmation, earthquake run, recommendations, fix and before/after complete.
- [ ] Earthquake runs through the module system; Child Safety module available or shown as "coming soon".
- [ ] Source badges and disclaimers visible; no medical/structural claims.

### Repo
- [ ] Public GitHub repo with full source and an open license.
- [ ] README: project, A2 fit, how to run (app + backend), architecture, module system, **Model Usage**.
- [ ] `.env.example` present, no real keys; no keys in the app bundle.
- [ ] Asset/model/source attributions included.

### Pitch & demo
- [ ] 8–15 slides; cover says **A2: Health & Wellbeing**.
- [ ] Business model, target users, competition included.
- [ ] Live demo rehearsed at least three times on the presentation phone and network.
- [ ] Screen mirroring tested; charger and hotspot ready; Do Not Disturb on.
- [ ] Backup demo video ready.

---

## 10. Team agreement summary

**Person A owns the contracts, backend and AI agent; Person B owns the on-device 3D and simulation; Person C owns the app flow, the Child Safety module and the pitch. We lock the shared and module contracts early, work mock-first, merge small PRs every 30–45 minutes and only show what runs on the phone. New hazards are added as modules, not rewrites. The demo works without model access, and any fallback is clearly labelled.**
