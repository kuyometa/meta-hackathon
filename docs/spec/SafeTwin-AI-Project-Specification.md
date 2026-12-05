# SafeTwin AI: Hackathon Project Specification

> **Version:** 3.0 · **Updated:** December 5, 2026 · **Event:** Meta × YTU Startup House Student Hackathon 2026  
> **Selected case:** **A2: Health & Wellbeing** (preventive health · injury prevention · social impact)  
> **Format:** Mobile app, iOS + Android (Expo / React Native)  
> **Pipeline:** **SAM 3.1 → SAM 3D Objects → MuJoCo physics → Muse Glimmer**  
> **Product summary:** An AI-powered home safety platform for injury prevention. The user photographs a room; SAM 3.1 finds every object, SAM 3D Objects rebuilds each one as a textured 3D model, a real physics engine (MuJoCo) runs the scenario on that twin, an independent check verifies the result, and a Muse Glimmer safety agent explains, recommends and tests fixes. Earthquake is the first module; child safety, elderly fall prevention, accessibility, fire, flood and workplace safety plug into the same core.  
> **Tagline:** *One scan. Endless scenarios. A safer tomorrow.*  
> **Related:** [Roadmap](roadmap.md) · [Team & Git Guide](SafeTwin-AI-Team-Guide.md)

> **How this repo applies v3 ([ADR-0004](../adr/0004-spec-v3-mujoco-pipeline.md)).** The product and pipeline below are the plan. Earlier decisions stay in force where this document is less specific:
> - **Folders and owners:** [ADR-0001](../adr/0001-stack-and-module-ownership.md) and ADR-0004. Paths such as `app/`, `modules/`, `shared/contracts/` and `demo/` below map to `frontend/`, `simulation/modules/`, `contracts/` and `contracts/fixtures/`. Persons A/B/C map to agent roles in ADR-0004.
> - **Perception and 3D:** [ADR-0003](../adr/0003-whole-room-3d-via-fal.md). The hosted model is **SAM 3 via fal.ai** (labelled `sam3`), plus SAM 3D Objects via fal.ai for the whole room, called only from Computer 1. Where this document says SAM 3.1, read SAM 3 via fal.ai.
> - **Glimmer:** [ADR-0002](../adr/0002-local-glimmer-and-demo-deployment.md). Self-hosted on Computer 1, reached through `GLIMMER_BASE_URL`; the rule fallback is the default.
> - **Contracts:** `contracts/` stays canonical. The JSON examples in §7 are targets; each change goes through a `type:contract` PR (protocol §7).

---

## 1. Purpose of this document and decision summary

This document collects the product, UX, architecture, AI integration, safety, demo and business decisions the team follows for SafeTwin AI during the hackathon. It is based on the **Student Hackathon Technical Brief**, the **Student Hackathon Rulebook**, the earlier ideation conversations and the platform/module expansion ideas. Model API access, naming and quotas must be verified on the team's own accounts; the interfaces below are the product's internal contract, not a verified provider API schema.

### Key decisions (v3)

| Decision | Choice |
|---|---|
| Challenge case | **A2: Health & Wellbeing** |
| Application format | Native mobile app (iOS + Android) with Expo / React Native; 3D view is a three.js page inside `react-native-webview`; Expo web build only as a backup |
| Product framing | Preventive health / home injury prevention / social impact, not an education product |
| Pipeline | **SAM 3.1** (masks) → **SAM 3D Objects** (textured mesh + layout per object) → Glimmer attribute estimation + user confirmation → physics prep (metric scaling, CoACD collision hulls, mass/inertia) → **MuJoCo** (realistic rigid-body physics, shake table) → independent verifier → **Glimmer** agent |
| Architecture | One shared core (photo → twin → physics → agent → report) + pluggable **Safety Modules** |
| Hackathon modules | **Earthquake** (P0) and **Child Safety** (P1, first stretch goal) |
| Core AI | SAM 3.1 perception; SAM 3D Objects for every relevant object (required, cached for the demo room); Muse Glimmer for structured attribute estimation and as a tool-calling safety agent |
| Physics | MuJoCo on the backend; seeded, repeatable; results played back on the phone with the SAM 3D meshes |
| Verification | Analytic rocking-block model (Housner) + mass sensitivity must agree with MuJoCo, else the finding is labelled **uncertain** |

### One-sentence product promise

**SafeTwin AI lets people photograph their own living space once, see their own furniture fall in realistic simulated scenarios, fix the most important risks and verify the difference, all on their phone.**

### Product principles

1. **Prevention, not diagnosis or certification.** SafeTwin AI is an awareness and prevention tool. It is not a medical device, a structural engineering assessment, a professional safety inspection or an earthquake prediction.
2. **Real space, verifiable digital twin.** Geometry comes from SAM 3D; real sizes, mass and contents are estimated by Glimmer and confirmed by the user; unknown dimensions, anchoring and materials are never shown as known.
3. **One core, many modules.** Every hazard type is a module on top of the same twin, viewer and agent. Adding a hazard must not require rewriting the app.
4. **Narrow, polished MVP; broad platform vision.** The demo completes one room with earthquake (and, if time allows, child safety) end-to-end. Other modules are roadmap.
5. **AI at the center of the workflow, physics as the referee.** Meta models build the twin and Glimmer reasons over it, calls safe tools and produces structured, sourced recommendations. Outcomes come from the physics engine and are checked by an independent model; AI never invents a simulation result.
6. **Honesty in the live demo.** Live model calls, cached output, demo data and rule-based fallback are always labelled.
7. **Action-oriented.** The user doesn't just see a hazard: they pick a fix, re-run the same scenario and track what they've completed.

---

## 2. Hackathon fit and submission constraints

### Case selection

**A2: Health & Wellbeing**: "applications for preventive health, patient tracking, healthy living and mental health." SafeTwin AI targets **preventive health** through home injury prevention for vulnerable groups (children, older adults, people with mobility needs) and disaster-related injuries. The cover slide must state: **A2: Health & Wellbeing**.

### Application format

The deliverable is a working **mobile app** (iOS and/or Android, both accepted by the brief). The demo runs on a real phone, mirrored to the projector. A simple website, landing page or presentation alone is not accepted. The user must be able to photograph/upload or open the demo room, confirm the objects, run a module, see results and apply a fix.

### Schedule and submission

- Hackathon start: **December 4, 2026, 19:00**. Core app logic and integration are developed after this time; open-source libraries are allowed.
- Checkpoint #1: **Dec 5, 11:00–12:00** · Mentoring: **Dec 5, 14:30–18:00** · Checkpoint #2: **Dec 5, 20:00–21:00** · Final Checkpoint: **Dec 6, 10:00–13:00**.
- Submission deadline: **December 6, 2026, 13:00** (GitHub + deck). Rehearsal 13:00–14:00, presentations 14:00–17:00.
- Presentation: 8–15 slides; 5-minute pitch + 5 minutes of jury Q&A; delivered by one team member.
- Public GitHub repo with full source, open-source license, README (project, how to run, architecture, **Model Usage**) and config files.
- A live working demo is mandatory; screenshots/mockups do not qualify. A backup video is allowed only as an outage fallback.
- Model API keys are not provided by the organizers; keys stay out of the repo and out of the app bundle.

### Design goals mapped to the jury

| Evaluation area | Visible evidence in SafeTwin AI |
|---|---|
| Technical execution & working demo | Stable on-device flow: photo → SAM 3D twin → MuJoCo run → verify → recommend → fix → compare |
| Depth of model use | SAM 3.1 masks feed SAM 3D Objects for every relevant object; Glimmer structured output (sizes, mass, contents) + tool calling (runs physics, applies fixes, compares) + retrieval from a verified source library |
| Case fit & problem understanding | Preventive health: injuries from furniture, home accidents for children and older adults |
| Impact & business case | Social impact for vulnerable groups; B2C + caregivers + institutions + insurers; module-based expansion |
| UX & design | Mobile-first flow, clear 3D hazard markers, explicit uncertainty, accessible controls |
| Pitch | Problem in 30 s, live demo, "one scan, endless scenarios", business model, roadmap |

---

## 3. Problem, users and solution

### Problem statement

- In earthquakes, a large share of injuries come from **falling and tipping furniture and objects** inside the home, not only from building damage.
- Homes are a leading place of injury for **young children** (falls, tip-overs, sharp edges, reachable sockets, small objects) and **older adults** (trips over rugs and cables, narrow passages, poor reach).
- Generic checklists don't look at *your* room; abstract advice rarely becomes action. Caregivers and institutions have no simple way to check and track home safety.

SafeTwin AI turns the user's own room into a personalized prevention scenario: **see the risk → understand why → fix it → verify the difference**. It complements, and never replaces, official guidance and professional inspections.

> Any statistic used in the pitch must cite its source and date (AFAD, WHO, Ministry of Health, etc.). No unsourced figures.

### Primary users (MVP)

- Parents of young children.
- Adults and families preparing their home for earthquakes.
- Students / dorm residents checking a room or shared space.

### Secondary users (vision)

- Caregivers of older adults, home-care services and nursing homes.
- Kindergartens, schools and dormitories.
- Municipalities, NGOs and disaster-preparedness programs.
- Insurers (prevention programs, within privacy safeguards).
- Occupational health & safety teams (workplace module).

### Core user stories

> As a parent, I want to scan my living room, confirm what the app detected, and see what could hurt my child in an earthquake and in everyday life, so I can fix the most important things first.

> As a user, I want to apply a fix (e.g. anchor the bookshelf) and re-run the same scenario to see what changed.

### Success criteria (hackathon demo)

- The demo room twin is built from **SAM 3.1 masks and SAM 3D meshes** (cached for the demo; one object live if latency allows).
- The user can confirm/edit Glimmer's estimates (size, mass, contents) for each object.
- At least one seeded MuJoCo earthquake scenario plays back on the phone with the SAM 3D meshes.
- Every tip/fall finding carries a verification status (`agree` / `uncertain`).
- At least two actionable, sourced recommendations; user can mark them done.
- At least one before/after comparison under identical conditions (same scenario, same seed).
- The full flow completes on a phone **without external services** (cached meshes, cached runs, rule fallback).
- **Stretch:** the same twin runs the Child Safety module with a different profile, proving the module system.
- Model usage, fallback source and simulation limits are visible in the app.

---

## 4. Scope and priorities

### P0: Mandatory for the demo

1. Mobile app with the core flow; demo room available offline.
2. Camera capture / gallery upload and a bundled demo room.
3. **Perception:** SAM 3.1 text-prompted masks per object (live, or cached for the demo photo).
4. **Reconstruction:** SAM 3D Objects mesh + texture + layout for every relevant object (cached for the demo room; `primitive_fallback` only if SAM 3D fails for an object, clearly labelled).
5. **Attribute estimation:** Glimmer structured output per object (type, real dimensions, material, estimated mass, contents, visible anchoring); confirmation screen where the user accepts or edits.
6. **Physics prep:** metric scaling of meshes, CoACD collision hulls, mass and inertia, floor/walls/door, one MJCF scene.
7. **Earthquake module on MuJoCo:** shake-table scenarios (seeded); events `wobble / slide / tip / fall / collide / path_obstructed / on_bed`.
8. **Verifier:** analytic rocking-block check + ±20% mass sensitivity per tall object → `agree / uncertain`.
9. **Playback:** SAM 3D glTF meshes + MuJoCo pose keyframes rendered in the phone's 3D view (three.js in WebView).
10. **Module system:** module hub + generic `SafetyModule` contract; earthquake runs through it (not hard-coded).
11. Glimmer safety agent: tool calling (run, verify, intervene, compare) + schema-validated analysis; rule-based fallback.
12. Recommendations with rationale, uncertainty, source and "mark as done".
13. Before/after comparison with the same scenario and seed.
14. Safety boundary, uncertainty, privacy note, source and verification badges.

### P1: If time allows (in this order)

1. **Child Safety module** (profile: child age → reach height, sharp edges, sockets, tip-over, small objects, open windows) using the `static_rules` engine on the same twin.
2. Live SAM 3D for one new object on stage (cached room stays the backup).
3. Recorded ground motion from AFAD TADAS (e.g. February 6, 2023) as a scenario, labelled as a ground record, not floor motion.
4. Elderly / Fall Prevention module (rugs, cables, narrow passages, reach), same engine.
5. Chain reaction view (tip-over → hits another object → blocked exit), from MuJoCo contacts.
6. Shareable session report without personal images.

### P2 / P3: Post-hackathon (see roadmap)

AI Room Optimizer · AI Scenario Generator (natural language) · AI Safety Instructor (adaptive, game-like) · Accessibility (wheelchair) · Fire (smoke/visibility training) · Flood (water level, visual) · Workplace safety · Re-scan verification of visible fixes · Institution dashboards.

### Out of scope for the hackathon

- Structural capacity, collapse prediction or building safety ratings.
- Medical diagnosis, fall-risk scoring of a person, or any clinical claim.
- Magnitude-based personal injury/survival predictions.
- Validated fire, fluid or structural physics.
- "Safe room / safe home" certificates or scores without expert review.
- Claims about wall anchoring, materials or real dimensions not visible or not confirmed.
- VR, multiplayer, multi-building or city-scale twins.

---

## 5. Product flow and screens

### Flow overview

```text
Home
  → Photo of the room (camera) / pick from gallery / open demo room
  → SAM 3.1 outlines objects → SAM 3D builds each object in 3D
  → Confirm objects: Glimmer's size, mass and contents estimates; edit or accept
  → Module hub: Earthquake · Child Safety · (locked: Elderly, Accessibility, Fire, Flood, Workplace)
  → Module profile (e.g. scenario, floor number, child age)
  → Run: MuJoCo simulation played back in the 3D view
  → Findings: simulation observations + verification badges + AI recommendations
  → Apply a fix → re-run same scenario and seed → compare
  → Safety report & completed actions
```

Bottom tab bar: **Home · Scan · Simulate · Agent · Reports**.

### Screens

#### 5.1 Home
- Name, tagline, short "prevention tool, not a professional inspection" note.
- Primary CTA **Scan a room**; secondary **Try the demo room**.
- Recent rooms and progress (completed fixes).

#### 5.2 Photo
- Camera capture with framing tips (whole room, furniture fully visible, good light); gallery upload; demo room.
- Before upload: clear notice of what is sent to which model provider and that photos are not stored by default.
- Progress steps shown visually: SAM 3.1 masks appear on the photo → each object turns into its SAM 3D model one by one. No Cached/Demo label in the UI (see §12 labels).
- On failure: friendly message + "Retry" + "Continue with demo room". No stack traces.

#### 5.3 Confirm objects
- One card per object: SAM 3D thumbnail, label, Glimmer's estimates (height, width, depth, material, mass, contents such as "top shelves full"), confidence.
- Edit any value; rename, remove, add; set a reference length (e.g. door height) if sizes look off.
- Unknowns (anchored? hidden contents? exact size?) shown explicitly as unknown.
- These confirmed values scale the SAM 3D meshes and set mass for the physics.

#### 5.4 Module hub
- Cards per module with status: **Available**, **Beta**, **Coming soon**.
- Each module shows what it checks and what it does not.

#### 5.5 Simulation / analysis view
- 3D room with the user's own SAM 3D objects (three.js in WebView): orbit, pinch-zoom, tap an object for details.
- Earthquake: scenario selector ("Light / Moderate / Strong training shake", labelled as floor acceleration in g, not magnitudes; optional recorded AFAD ground motion), play / pause / replay / slow motion, reduced-motion option.
- Physics panel: floor acceleration over time and each tall object's tilt against its tipping limit, with the verification badge.
- Exit path drawn on the floor; turns red when a fallen object blocks it. Footprints of fallen objects highlighted.
- Child Safety: profile input (age), hazard markers on reachable/sharp/unstable objects; no physics needed.
- Only show events the engine actually computed.

#### 5.6 Findings & fixes
- "Simulation observation", "Rule finding" and "AI recommendation" visually separated.
- Each recommendation: title, why, priority, uncertainty, source link, fix action, "mark as done".
- Apply fix → re-run with the same seed/profile → before/after view. "Improved" refers only to the simulated/rule result.

#### 5.7 Agent
- Ask in natural language ("What if the quake happens while I sleep?"). Glimmer maps it to allowed modules, scenarios and interventions only.

#### 5.8 Reports
- Room, modules run, findings, completed fixes, data sources (live / demo / rule-based). Sharing excludes room photos by default.

---

## 6. Technical architecture

### Stack

| Layer | Choice | Responsibility |
|---|---|---|
| Mobile app | Expo + React Native + TypeScript | Screens, navigation, camera, state |
| 3D view | three.js page inside `react-native-webview` (GLTFLoader) | SAM 3D meshes, hazard markers, exit path, pose playback |
| Perception | SAM 3 via fal.ai adapter (ADR-0003; this plan calls it SAM 3.1) | Text-prompted masks, boxes, scores per object |
| 3D reconstruction | SAM 3D Objects via fal.ai adapter (ADR-0003); no hosted Meta endpoint and no local GPU large enough | Textured mesh + layout per masked object, exported as glTF |
| Physics prep | trimesh + CoACD | Metric scaling, collision hulls, volume, mass and inertia |
| Physics engine | MuJoCo (Python bindings) | Shake-table simulation, contacts, anchoring as weld constraints, pose export |
| Verifier | Analytic rocking-block model (NumPy) | Independent tip/no-tip check + mass sensitivity |
| API | Python FastAPI | Keys, model adapters, module loader, validation, job queue for SAM 3D |
| AI orchestration | Muse Glimmer, **self-hosted** from open weights on Computer 1's GPU, behind a provider adapter (ADR-0002) | Structured attribute estimation, tool calling, structured safety analysis |
| Data | In-memory/session store + file cache for meshes and runs; Supabase/Postgres later | Rooms, meshes, runs, fixes, reports |
| Deployment | Backend, MuJoCo and the local Glimmer server on Computer 1; fal.ai calls from Computer 1; dev/preview build on the demo phone over the same Wi-Fi or a hotspot; bundled demo room as offline backup (ADR-0002, ADR-0003) | Live demo |

> Validate **SAM 3D access and time per object**, **MuJoCo shake-table behaviour** and **glTF playback on the real phone** in the first hours. No critical path may depend on an unreachable service: every demo mesh and run is cached.

### Component diagram

```mermaid
flowchart TB
  subgraph App[Mobile App - Expo / React Native]
    SCAN[Photo & Upload] --> CONF[Confirm Objects]
    CONF --> HUB[Module Hub]
    HUB --> VIEW[3D View: three.js in WebView, glTF + pose playback]
    VIEW --> FIND[Findings, Fixes & Report]
    AGUI[Agent Chat]
  end

  subgraph Core[Backend Core]
    API[SafeTwin API v1]
    PERC[SAM 3.1 Adapter]
    REC3D[SAM 3D Objects Adapter]
    ATTR[Glimmer Attribute Estimator]
    PREP[Physics Prep: scaling, CoACD, mass/inertia, MJCF]
    TWINSVC[Twin Service]
    LOADER[Module Loader]
    ENG[Engines: physics_mujoco, static_rules, ...]
    VER[Verifier: rocking-block + mass sensitivity]
    AGENT[Agent Runtime: Glimmer + tools]
    FB[Rule-based Fallback]
    SRC[Verified Source Library]
    STORE[Session Store + mesh/run cache]
  end

  subgraph Modules[Safety Modules]
    EQ[earthquake]
    CH[child_safety]
    MORE[elderly, accessibility, fire, flood, workplace ...]
  end

  App <--> API
  API --> PERC --> REC3D --> PREP
  PERC --> ATTR --> PREP
  PREP --> TWINSVC
  API --> LOADER & AGENT & STORE
  LOADER --> Modules
  Modules --> ENG
  ENG --> VER
  AGENT --> ENG & VER & SRC & FB
```

### Module boundaries

- **App:** knows nothing about providers, keys or prompts; talks only to API v1. Renders any module's results through shared components; the 3D view only loads glTF meshes and pose keyframes.
- **Model adapters (SAM 3.1, SAM 3D, Glimmer):** convert provider formats into SafeTwin schemas; own timeouts, retries, caching and fallback.
- **Physics prep:** the only place where SAM 3D meshes become physical bodies (scale, collision hulls, mass, inertia). Uses only user-confirmed sizes and masses.
- **Twin service:** single source of truth for `Room` and `Object[]`; every module reads from it.
- **Module loader:** discovers module definitions, validates them, exposes them to the app and agent.
- **Engines:** deterministic and seeded. Modules choose an engine; engines never call AI.
- **Verifier:** independent of MuJoCo; can downgrade an engine finding to `uncertain`, never upgrade it.
- **Agent runtime:** one runtime for all modules; each module supplies its prompt, tool subset and allowed sources. Glimmer cannot invent events or silently change geometry.
- **Fallback:** cached meshes, cached runs, fixtures and rule results use the same schemas, marked by `source`.

### 6.1 Safety Module contract

A new hazard type = a new folder in `modules/` (in this repo: `simulation/modules/`), not a new app.

```ts
interface SafetyModule {
  id: string;                         // "earthquake" | "child_safety" | "elderly" | ...
  version: string;                    // "1.0.0"
  title: string;
  status: "available" | "beta" | "coming_soon";
  profileInputs: ProfileField[];      // e.g. { key: "childAgeYears", type: "number", min: 0, max: 12 }
  hazardRules: HazardRule[];          // deterministic checks on the twin
  engine: "physics_mujoco" | "static_rules" | "reach_and_path" | "smoke_visibility" | "water_level";
  scenarios?: ScenarioPreset[];       // seeded, repeatable ground-motion profiles
  verifier?: "rocking_block";         // independent check that can mark a finding uncertain
  interventions: InterventionType[];  // allowed fixes for this module
  agent: {
    promptId: string;
    tools: AgentToolName[];           // subset of the core allowlist
    outputSchema: "SafetyAnalysis.v1";
  };
  sourceRefs: string[];               // allowed citations
  disclaimer: string;
}
```

**Scalability rules**
- Modules never touch perception, reconstruction, the twin schema or the 3D viewer.
- All modules return `ModuleRunResult` and `SafetyAnalysis`, so reports, comparisons and UI work automatically.
- Cross-module features (chain reactions, Room Optimizer, Scenario Generator, Safety Instructor) live in the agent runtime, not inside modules.
- New engines are added only when a module truly needs new behaviour (fire, flood); child, elderly and accessibility reuse `static_rules` / `reach_and_path`.

### Planned modules

| Module | Engine | Profile inputs | Example rules / events | Status |
|---|---|---|---|---|
| `earthquake` | `physics_mujoco` + `rocking_block` verifier | scenario, floor number | tip, fall, slide, collide, on_bed, path_obstructed | P0 |
| `child_safety` | `static_rules` | child age | within reach + sharp edge, reachable socket, unstable TV, small objects, open window | P1 |
| `elderly` | `static_rules` | mobility aid, vision | rug/cable trip hazards, narrow passage, high shelf reach | P1 |
| `accessibility` | `reach_and_path` | wheelchair width, turning radius | door clearance, turning space, path width | P2 |
| `fire` | `smoke_visibility` | occupants, location of fire | exit visibility, blocked route, evacuation decisions | P2 |
| `flood` | `water_level` | water height | electronics/valuables below level, blocked access | P3 |
| `workplace` | `static_rules` + `physics_mujoco` | site type | falling materials, blocked aisles | P3 |

---

## 7. Data model and service contracts

All services share a `sessionId`. Dimensions are in meters; `confidence` is an optional estimate in `[0,1]`, not a calibrated probability. API version: `v1`.

### 7.1 Object

```json
{
  "id": "obj_01",
  "label": "bookshelf",
  "displayName": "Bookshelf",
  "category": "furniture",
  "source": "sam31|user|demo",
  "confidence": 0.82,
  "bbox2d": { "x": 0.12, "y": 0.18, "width": 0.22, "height": 0.61 },
  "mask": { "rle": "...", "score": 0.91, "source": "sam31" },
  "transform": { "position": [1.2, 0.0, -0.4], "rotation": [0, 0, 0], "scale": [1, 1, 1] },
  "dimensionsM": { "width": 0.8, "height": 1.9, "depth": 0.3, "source": "glimmer_estimate|user_confirmed", "confidence": 0.6 },
  "mesh": { "kind": "sam3d|sam3d_cached|primitive_fallback", "url": "demo/meshes/obj_01.glb", "metricScale": 1.37, "triangles": 18000 },
  "collision": { "method": "coacd", "hulls": 6, "url": "demo/meshes/obj_01_hulls.json" },
  "physics": {
    "massKg": 45, "massSource": "glimmer_estimate|user_confirmed", "massUncertainty": 0.2,
    "comHeightM": 1.05, "contents": "books, full", "inertiaFrom": "mesh_volume",
    "friction": 0.4, "anchored": "unknown", "mobility": "free"
  },
  "attributes": { "sharpEdges": "unknown", "electrical": false, "heightFromFloorM": 0.0, "material": "particle_board" }
}
```

`anchored` is `yes|no|unknown` (default `unknown`; treated as not anchored in simulation and shown as an assumption). `metricScale` is the factor that brings the SAM 3D mesh to the user-confirmed size. `attributes` is an open map that modules can read (e.g. `sharpEdges`, `electrical`); unknown values stay `unknown`.

### 7.2 Room session

```json
{
  "apiVersion": "v1",
  "sessionId": "sess_demo_01",
  "room": {
    "name": "Living room",
    "dimensionsM": { "width": 4.0, "length": 5.0, "height": 2.7, "source": "user_confirmed" },
    "imageRef": null,
    "privacy": { "persistImage": false }
  },
  "objects": [],
  "openings": [{ "id": "door_01", "kind": "door", "position": [0, 0, 2.5], "widthM": 0.9 }],
  "provenance": { "pipelineSource": "demo", "createdAt": "2026-12-05T10:00:00Z" }
}
```

### 7.3 Endpoints

| Method & path | Purpose |
|---|---|
| `POST /api/v1/rooms/analyze` | Image → SAM 3.1 masks + Glimmer attribute estimates per object (or fixture) |
| `POST /api/v1/rooms/{sessionId}/reconstruct` | SAM 3D Objects mesh + layout per object (async job; cached for the demo room) |
| `PUT /api/v1/rooms/{sessionId}` | Save user-confirmed sizes, masses, contents → physics prep (scaling, CoACD, MJCF) |
| `GET /api/v1/rooms/{sessionId}/assets` | glTF meshes + scene layout for the 3D view |
| `GET /api/v1/modules` | List modules with status and profile inputs |
| `POST /api/v1/modules/{moduleId}/run` | Run a module on the twin with a profile/scenario |
| `POST /api/v1/modules/{moduleId}/compare` | Baseline vs. interventions, same scenario/seed |
| `POST /api/v1/agent/analyze` | Glimmer analysis/recommendations for a run |
| `POST /api/v1/agent/ask` | Natural-language question → allowed module/scenario/intervention |

### 7.4 Image analysis response

```json
{
  "apiVersion": "v1",
  "sessionId": "sess_123",
  "source": "live|cached|demo|fallback",
  "objects": [],
  "warnings": ["Dimensions cannot be determined precisely from the image; please verify."],
  "modelRuns": [
    { "provider": "sam31-adapter", "status": "ok|degraded|mock", "latencyMs": 1200 },
    { "provider": "glimmer-attributes", "status": "ok|degraded|mock", "latencyMs": 3400 }
  ]
}
```

Reconstruction (`/reconstruct`) returns per object: `mesh.kind`, `mesh.url`, layout pose and `modelRun` for `sam3d-adapter`. Objects that fail fall back to `primitive_fallback` boxes with the confirmed size, and the app labels them.

Errors: `400` invalid input · `413` too large · `422` unresolvable · `429` rate limit · `502/504` provider error/timeout. The app offers retry and the demo room.

### 7.5 Module run: `POST /api/v1/modules/{moduleId}/run`

Request (earthquake):

```json
{
  "apiVersion": "v1",
  "sessionId": "sess_123",
  "profile": { "floorNumber": 4 },
  "scenario": {
    "id": "shake_training_medium_v1",
    "label": "Moderate training shake",
    "durationSec": 9,
    "motion": {
      "type": "synthetic_floor|recorded_ground",
      "peakFloorAccelG": 0.5, "frequencyHz": 0.75, "azimuthDeg": 40, "seed": 42,
      "record": null
    }
  },
  "interventions": []
}
```

`recorded_ground` uses an AFAD TADAS strong-motion record (station and event stored in `record`); it is labelled as ground motion, not the motion of the user's floor.

Request (child safety):

```json
{ "apiVersion": "v1", "sessionId": "sess_123", "profile": { "childAgeYears": 2 }, "interventions": [] }
```

Shared response: `ModuleRunResult`:

```json
{
  "runId": "run_123",
  "moduleId": "earthquake",
  "engine": "physics_mujoco",
  "source": "engine|cached_run|demo",
  "scenario": { "id": "shake_training_medium_v1", "seed": 42 },
  "events": [
    { "objectId": "obj_01", "event": "tip", "timeSec": 4.5, "severity": "high", "evidence": "engine_observed" },
    { "objectId": "obj_01", "event": "path_obstructed", "target": "door_01", "timeSec": 5.1, "evidence": "engine_observed" },
    { "objectId": "obj_02", "event": "on_bed", "target": "bed_01", "timeSec": 4.8, "evidence": "engine_observed" }
  ],
  "verification": [
    { "objectId": "obj_01", "engine": "tip", "analytic": "tip", "massSensitivity": "stable", "status": "agree" },
    { "objectId": "obj_02", "engine": "tip", "analytic": "tip", "massSensitivity": "flips_at_-20%", "status": "uncertain" }
  ],
  "findings": [
    { "objectId": "obj_07", "rule": "reachable_socket", "severity": "medium", "evidence": "rule_check", "detail": "Socket at 0.3 m is within reach for age 2 profile." }
  ],
  "playback": { "fps": 60, "keyframesUrl": "runs/run_123.poses.json", "meshesUrl": "rooms/sess_123/assets" },
  "summary": { "eventCount": 3, "findingCount": 1, "blockedRoutes": ["door_01"], "limitations": ["Rigid bodies; masses estimated; floor motion simplified."] }
}
```

`events` come from simulation engines, `findings` from rule engines; a module may return either or both. `verification` comes from the independent verifier and can only lower confidence. Same input + seed → same result.

### 7.6 Agent analysis: `POST /api/v1/agent/analyze`

Inputs: module id, profile, confirmed twin summary, `ModuleRunResult`, allowed interventions, allowed source IDs.

```json
{
  "apiVersion": "v1",
  "moduleId": "earthquake",
  "source": "muse_glimmer|rule_fallback|demo",
  "headline": "Anchor the bookshelf next to the door",
  "observations": [
    { "objectId": "obj_01", "text": "In this scenario the bookshelf tipped over and blocked the door.", "basis": "simulation_event", "verification": "agree", "confidence": "medium" }
  ],
  "recommendations": [
    {
      "id": "rec_01",
      "title": "Consider anchoring the bookshelf to the wall",
      "why": "It tipped in the simulation and blocked the only exit.",
      "actionType": "anchor|move_object|lower_heavy_items|keep_exit_clear|cover_socket|guard_edge|remove_trip_hazard|learn_source",
      "targetObjectId": "obj_01",
      "priority": "high|medium|low",
      "uncertainty": "Wall type and existing anchoring could not be determined from the photo.",
      "sourceRefs": ["src_afad_home_preparedness"]
    }
  ],
  "followUpQuestion": "Is anyone sleeping in this room?",
  "disclaimer": "Prevention awareness tool, not a professional safety or structural assessment."
}
```

### 7.7 Comparison: `POST /api/v1/modules/{moduleId}/compare`

- Same module, scenario, seed, engine, profile and room scale; only `interventions[]` differ.
- Response: event/finding diff, verification status for both runs, and assumptions used (e.g. "anchored with a weld to the wall").
- Interventions are counterfactual assumptions (e.g. `anchor_assumed`), not claims that a real fix was installed.

### Error envelope

```json
{ "error": { "code": "MODEL_TIMEOUT", "message": "Image analysis could not be completed right now.", "retryable": true, "fallbackAvailable": true, "requestId": "req_abc" } }
```

No stack traces, keys or internal details in client responses. No raw photos or personal prompts in logs.

---

## 8. AI and model usage plan

The four stages are each doing real work in the product; none is decorative.

### SAM 3.1: perception
- In this repo: SAM 3 via fal.ai (`fal-ai/sam-3/image`), labelled honestly as SAM 3 (ADR-0003).
- Text-prompted detection and segmentation of visible objects (bookshelf, TV, wardrobe, table, bed, sockets, rugs, cables, door/window).
- Each mask feeds both SAM 3D Objects (geometry) and Glimmer (attributes). Output is candidates; the user confirms the final twin.

### SAM 3D Objects: 3D reconstruction
- In this repo: `fal-ai/sam-3/3d-objects` from Computer 1, whole room, demo room generated once and cached (ADR-0003).
- Every relevant masked object becomes a textured mesh with its layout in the room, exported as glTF. Robust to partial occlusion, but hidden surfaces are generated, not observed.
- SAM 3D output is **not metric**: physics prep scales each mesh to the user-confirmed size before it becomes a physical body.
- Demo room meshes are generated in advance and cached; one new object can be reconstructed live if latency allows. If reconstruction fails for an object, a labelled `primitive_fallback` box with the confirmed size is used.

### Muse Glimmer: attribute estimation (structured output)
- Input: photo + masks (+ SAM 3D thumbnails). Output per object, schema-validated: type, real dimensions with confidence, material, estimated mass with uncertainty, contents (e.g. "top shelves full" → higher centre of mass), visible anchoring (`yes/no/unknown`).
- The user confirms or edits every value before it reaches the physics.

### Muse Glimmer: safety agent (tool calling)
1. Translates natural-language questions into allowed module/scenario/intervention intents ("What if it happens while I sleep?").
2. Calls allowlisted tools: `get_room_summary`, `list_modules`, `run_simulation`, `get_run_results`, `verify_run`, `apply_intervention`, `compare_runs`, `get_sources`, `create_recommendation_plan`.
3. Relates events, verification status and findings to the room context and the verified source library (retrieval).
4. Produces schema-validated recommendations, uncertainty and a follow-up question.
5. Never presents something the engine didn't compute as a real event; a finding marked `uncertain` by the verifier is presented as uncertain.

**Permissions:** no arbitrary code, URLs or unbounded parameters. Every tool call is validated (schema, permissions, ranges) by the backend.

**Future agent features (built on the same runtime):** Room Optimizer (generate layouts → run MuJoCo → rank by criteria, respecting budget and "don't move" items), Scenario Generator, Chain Reactions, Safety Instructor.

### Muse Image
- Concept visuals and pitch imagery only; never a substitute for the working demo. Sources noted in docs.

### Deterministic responsibilities (no AI)
- Mesh scaling, collision hull generation (CoACD), mass and inertia, coordinate transforms.
- MuJoCo simulation, event extraction (tip, fall, collide, path_obstructed, on_bed), analytic verification, rule checks (reach heights, path widths), scenario limits.
- Before/after uses the same engine, scenario, seed and parameters.
- Safety guidance text comes from the verified source library; the model cannot invent sources.

### Guardrails
- Output validated with Pydantic/Zod; one repair attempt, then fallback.
- `sourceRefs` limited to server-defined IDs.
- Text inside images or user notes is not treated as instructions.
- Profile data (child age, mobility aid) is user-declared, used only to adapt recommendations; no inference about people from photos.
- Recommendations are never framed as medical advice or professional inspection.

---

## 9. Fallback and resilience

Fallback is an explicit, labelled operating mode, not a way to hide errors.

1. **Live:** model call or simulation succeeds and is validated.
2. **Cached:** previously generated valid output for the same demo image (SAM 3.1 masks, SAM 3D meshes, Glimmer estimates, MuJoCo runs for every scenario and fix shown in the demo).
3. **Demo fixture:** bundled demo room meshes and runs (shipped inside the app).
4. **Primitive fallback:** if SAM 3D fails for one object, a box with the confirmed size, labelled in the UI.
5. **Rule fallback:** deterministic recommendation templates per module.
6. **Core-only:** if the backend is unreachable, the app plays bundled demo results for the demo room.

- Same schemas in all modes; every response has `source` and `modelRun.status`; every mesh has `mesh.kind`.
- UI labels (human decision, 2026-12-05, #144): **no "Cached" or "Demo" labels** anywhere in the app. Result screens carry one quiet credit line, **"Muse Glimmer · SAM 3D · MuJoCo"**. An agent result that did not come from Glimmer shows a small **"Rule-based"** note, so rule text is never presented as AI. **Physics verified / Uncertain** stays. `source` stays in the API and contracts.
- Timeouts ~15–25 s for Glimmer and SAM 3.1; SAM 3D runs as an async job with progress; the demo room is always one tap away.

### Early technical risks to test

- SAM 3D Objects: resolved by ADR-0003 (fal.ai, about 149 s for 7 objects, per-object GLBs with translation and scale). Remaining risk: fal credit and latency for a live object.
- Do SAM 3D meshes become stable MuJoCo bodies after scaling and CoACD (no interpenetration at start, objects rest on the floor)?
- Does a box of known size on the MuJoCo shake table start tipping near `tan(α) · g` (engine validation)?
- Does the three.js WebView load the textured glTF meshes and play 60 fps keyframes smoothly on the demo phone?
- Does the self-hosted Glimmer fit 8 GB VRAM with acceptable latency (ADR-0002)? Does the fal.ai key and quota hold for SAM 3 / SAM 3D (ADR-0003)?
- Can the phone reach the backend on venue Wi-Fi? Is there a hotspot backup?
- Does the full P0 flow complete with the network off?

---

## 10. Simulation and accuracy limits

### Physics engine: MuJoCo shake table

- The room floor (with its walls) is a body driven along two horizontal axes by the scenario motion; objects are free rigid bodies resting on it, colliding with the floor, walls and each other through their CoACD hulls.
- Masses come from user-confirmed estimates; inertia from mesh volume, with the centre of mass raised when contents are top-heavy. Friction uses material defaults.
- Anchoring is modelled as a weld (or tendon) between the object's top and the wall; it is a counterfactual assumption ("if anchored"), not a claim that a real fix was installed.
- Scenario motion is either a **synthetic floor-acceleration profile** (training levels Light 0.2 g, Moderate 0.5 g, Strong 0.8 g; seeded) or a **recorded ground motion** from AFAD TADAS. Synthetic levels are not earthquake magnitudes; recorded ground motion is not the motion of the user's floor (buildings amplify or filter it).
- Same scene + scenario + seed → same result. Poses are exported at 60 fps for playback.

### Independent verification

- **Engine validation (once, in the README):** a box of known size on the shake table must start tipping close to the static threshold `tan(α) · g`, where `α = atan(half depth / centre-of-mass height)`.
- **Per run:** for every tall object, the analytic rocking-block model (Housner) is run on the same motion. If it disagrees with MuJoCo on tip / no tip, the finding is marked **uncertain**.
- **Sensitivity:** the run is repeated with mass ±20%; if the outcome flips, the finding is marked **uncertain** and the UI says which input matters ("depends on how full the top shelves are").
- The verifier can only lower confidence, never raise it.

### Known limits
- SAM 3D hidden surfaces are generated; real dimensions come only from user confirmation.
- Rigid bodies only: no breaking furniture, no doors swinging open, no falling contents inside cabinets.
- Masses and contents are estimates; walls and floor are idealized; the building's own response is not modelled.
- The UI says "observed in this scenario", never "will happen".

### Rule-based modules (child, elderly, accessibility)

Rules use confirmed or estimated dimensions and user-declared profiles (e.g. typical reach heights by age band from a cited source). Uncertain dimensions lower the confidence of a finding and are shown as such.

### Safe wording

**Use:** "In this scenario the bookshelf tipped and blocked the door." "This socket may be within reach for a 2-year-old." "Consider anchoring…"  
**Avoid:** "Your home is unsafe." "Your child will be injured." "This fix guarantees safety." "The AI measured your building's strength." Any diagnostic or clinical language.

### Sourced content

- Verified pages from AFAD, WHO, Ministry of Health and similar bodies; title, URL and access date stored in the source library.
- Each recommendation links to a source; if no source supports it, the agent must not present it as established guidance.

---

## 11. Privacy, security and accessibility

### Privacy
- Room photos are private home data. Upload is optional; the demo room is always available.
- Default: photo processed for analysis only, not stored. If deletion can't be guaranteed, say so and state retention/provider.
- The user is told at capture time if the photo goes to a model provider.
- Profile data (child age, mobility) stays in the session and is not shared.
- No raw photos, tokens, full prompts or identifying metadata in logs. Shared reports exclude photos by default.

### Security
- Keys only in backend secrets, never in the repo, screenshots or the app bundle.
- Upload type/size validated; file names untrusted.
- Object IDs, assets, modules and actions validated per session.
- Agent tools allowlisted and range-limited; no state change without validated output.
- Links restricted to the source library; no free web access for the model in the MVP.

### Accessibility & usability
- Large touch targets, screen-reader labels (VoiceOver/TalkBack), dynamic type.
- Risk never conveyed by color alone; icons and text accompany it.
- Pause and reduced-motion options for the simulation.
- Turkish and English UI copy; short, consistent terms.

---

## 12. UX, visual language and copy

- Calm, caring, health-oriented look: reassuring, not fear-driven.
- Light/dark themes; neutral grey with a violet primary (changed from teal/blue by the human on 2026-12-05, #136/#137); risks in measured amber/red with icons. 3D room: angled start view, soft shadows, grid floor; no glows.
- Every risk comes with a reason and a fix. One clear primary action per screen.
- Labels: "AI recommendation", "Simulation observation", "Physics verified" / "Uncertain", "Rule finding", "Confirmed by you", "3D by SAM 3D" / "Approximate box".

**Sample copy**
- Headline: **Photograph your room. See it shake. Prevent the injury.**
- Sub: "Photograph a room or try the demo. SafeTwin finds what could hurt you or your family, and helps you fix it."
- Boundary: "SafeTwin is a prevention awareness tool. It is not a medical, structural or professional safety assessment."
- Rule-based note: shown only when an agent result is not from Glimmer.
- Uncertainty: "We can't tell from this photo whether this furniture is anchored."

---

## 13. Demo script (90–120 s inside the 5-minute pitch)

1. **Problem (10 s):** "Your building can survive an earthquake and your room can still hurt you. Everyone says 'anchor your furniture'; nobody shows you which piece and why, in *your* room."
2. **Photo (15 s):** Open the demo room photo; SAM 3.1 outlines each object; SAM 3D turns them into 3D one by one.
3. **Confirm (10 s):** Glimmer's estimates appear ("wardrobe, ~2.2 m, top shelves full"); one tap to confirm.
4. **Earthquake (25 s):** Run the strong training shake in MuJoCo: the user's own bookshelf tips and blocks the door, the wardrobe falls onto the bed. Badge: **Physics verified**.
5. **Agent (15 s):** Glimmer explains the risk with a verified source and proposes fixes. If the text is rule-based, the "Rule-based" note is visible.
6. **Fix & compare (20 s):** "Anchor the wardrobe and the bookshelf" → same seed → both stay standing, exit stays clear.
7. **Same twin, new module (15 s):** Switch to **Child Safety**, enter "2 years" → reachable socket, sharp table edge, unstable TV highlighted. *One scan, endless scenarios.*
8. **Close (10 s):** Safety report; roadmap of upcoming modules.

### Demo safety plan
- Run the app on the presentation phone with screen mirroring tested at the venue.
- Demo room meshes and every MuJoCo run used in the script bundled in the app; backend reachable via venue Wi-Fi with a hotspot backup.
- Charger, cables, adapter; Do Not Disturb on; notifications off.
- Backup video recorded; used only if the live demo fails, and said so.
- One person presents; one drives the phone; one handles technical Q&A support.

---

## 14. Business model and market narrative

### Positioning
A **preventive home-safety platform**: one scan powers many safety modules. Social impact first (children, older adults, disaster preparedness), with sustainable B2C and B2B revenue.

### Revenue options

| Segment | Model | Reason to buy |
|---|---|---|
| Families / individuals | Freemium → premium (multiple rooms, all modules, history) | Protect children/parents; peace of mind |
| Caregivers, home-care, nursing homes | Subscription per facility / per resident | Fall-prevention checks, documented actions |
| Kindergartens, schools, dorms | Annual institutional license | Standardized safety checks and tracking |
| Municipalities, NGOs, disaster programs | Program license | Broad, accessible prevention campaigns |
| Insurers | Partnership / prevention programs | Fewer claims, engaged customers (with privacy safeguards) |
| Companies / OHS firms | Workplace module, per-site license | Occupational safety training and audits support |

### Assumptions to validate
- Will parents and caregivers scan rooms and upload photos? What privacy guarantees do they need?
- Do caregivers/institutions pay for documented prevention checks?
- Is SAM 3D + simulation cost per room (GPU time) compatible with a free tier?
- Which module drives retention (earthquake is seasonal; child/elderly safety is continuous)?

Market sizes must be cited with source and date; prefer a clear first segment (parents of young children) and a pilot plan over unsourced totals.

### Differentiation
Not "the first earthquake simulator". The difference: one phone photo → the user's own furniture rebuilt in 3D by SAM 3D → realistic physics with independent verification → **multiple safety modules on the same twin** → tool-calling agent with sourced recommendations → verified before/after. Competitor research must be updated and claims sourced before the pitch.

---

## 15. Risk register

| Risk | Impact | Early signal | Mitigation |
|---|---|---|---|
| SAM 3D access / GPU / latency | No 3D twin | fal.ai fails or credit runs out | Provider decided in ADR-0003 (fal.ai); demo-room meshes generated once and cached; live only for one object |
| SAM 3D mesh quality for physics | Unstable or exploding simulation | Interpenetration, jitter at rest | CoACD hulls, mesh simplification, settle step before shaking; labelled primitive fallback per object |
| Unscaled / single-view geometry | Wrong physics | Sizes look off | Glimmer estimates + user confirmation + reference length; uncertainty labels |
| Unknown mass and contents | Wrong tip/no-tip | Result flips with ±20% mass | Sensitivity check marks finding **uncertain**; ask the user about contents |
| MuJoCo setup time | Physics late | Box test not passing by morning | Validate with box first; earthquake module only; analytic verifier as safety net |
| Mobile 3D performance | Demo stutters | Low FPS in WebView | Simplified meshes, compressed textures, keyframed playback; Expo web backup |
| Model API access/latency | Live AI fails | First call fails or is slow | Mock-first, cache, bundled fixtures |
| Unsafe or overconfident advice | Trust & safety | Unsourced, absolute or clinical language | Schema, source allowlist, rule fallback, wording review |
| Scope creep (too many modules) | P0 incomplete | Work starts on fire/flood | Earthquake + child only; rest is roadmap |
| Module system over-engineered | Time lost | Abstractions before a working flow | Build earthquake first, then extract the contract |
| Venue network / phone ↔ backend | Calls fail on stage | Wi-Fi drops | Bundled demo, hotspot, local backend |
| Personal image & profile data | Privacy risk | Photos in logs/storage | No retention by default, secrets management, demo photo |
| Misread as medical/structural verdict | Credibility | "Your home is unsafe" language | Labels, disclaimers, banned-claims check |

---

## 16. README and repo contents

```text
README.md
LICENSE                       # MIT or Apache-2.0
.env.example                  # variable names only
frontend/                     # Expo / React Native mobile app (+ viewer/ three.js page for the WebView)
backend/                      # FastAPI API v1, fal.ai and Glimmer adapters, agent runtime, module loader, source library
simulation/                   # Python library: SAM pipelines, physics prep, MuJoCo engine, verifier, pose export
  modules/
    earthquake/               # module.json, rules, scenarios, prompt, sources
    child_safety/
contracts/                    # JSON Schemas, OpenAPI v1, scene contract
  fixtures/                   # demo room, cached SAM 3D meshes and MuJoCo runs (canonical copies)
docs/
  spec/                       # this specification, team guide, roadmap
  adr/                        # architecture decisions (ADR-0001 to ADR-0004)
  model-usage.md
  physics-validation.md       # box test vs tan(α)·g, verifier agreement
```

README sections:
1. Project and **A2: Health & Wellbeing** fit.
2. Problem and solution.
3. Demo: how to install/run the app (Expo Go / dev build / APK) and the demo flow.
4. Running locally (app + backend).
5. Architecture, data flow and the **Safety Module system** (how to add a module).
6. **Model Usage:** SAM 3.1 (masks), SAM 3D Objects (meshes), Muse Glimmer (structured attributes + tool-calling agent), Muse Image (pitch visuals): where and how; versions/providers as verifiable; caching and fallback; what AI does not do (physics outcomes come from MuJoCo and the verifier).
7. Physics: MuJoCo setup, scenarios, engine validation and independent verification.
8. Privacy and safety limits.
9. Team roles.
10. License and third-party attributions (SAM 3.1, SAM 3D, MuJoCo, CoACD, three.js, AFAD TADAS if used).
11. Screenshots and known limitations.

`.env.example`: `GLIMMER_BASE_URL=`, `GLIMMER_MODEL=` (ADR-0002), `FAL_KEY=` (SAM 3 + SAM 3D via fal.ai, Computer 1 only, ADR-0003), `MODEL_PROVIDER=`, `DATABASE_URL=`, `EXPO_PUBLIC_API_URL=`. No real keys.

---

## 17. Definition of done

P0 is done when:

- The app installs and opens on the demo phone; no blank or crashed screens in the main flow.
- The demo room twin is made of SAM 3D meshes (cached), placed from SAM 3.1 masks, scaled to confirmed sizes.
- The demo room flow completes with the network off.
- Verification badges and the model credit line are visible wherever results appear; the "Rule-based" note whenever agent text is not from Glimmer. No em dashes in UI copy.
- Earthquake runs on MuJoCo through the generic module contract; the simulation can pause/replay with the same seed; the engine validation (box test) is documented.
- At least one recommendation can be marked done, and a before/after comparison is shown.
- Copy separates AI recommendation, simulation observation, rule finding and user-confirmed data.
- Privacy, safety and simplification notes are visible on the results screen.
- Public repo, license, README (incl. Model Usage) and deck are submitted before 13:00.
- The demo has been rehearsed at least three times on the presentation phone.

---

## 18. Sources and assumptions

- **Student Hackathon 2026 Technical Brief:** A1–A4 cases (A2: preventive health, patient tracking, healthy living, mental health); accepted formats (iOS, Android, Web, Mac); start/submission times; Muse Glimmer preference; team-provided keys; jury criteria; repo, README/Model Usage, 8–15 slides and live-demo requirements.
- **Student Hackathon Rulebook:** schedule, mandatory checkpoints/mentoring, 5 + 5 minute presentation format.
- **Ideation conversations:** SafeTwin AI name; SAM 3.1 → SAM 3D → MuJoCo → Glimmer pipeline; analytic rocking-block verification; Glimmer attribute estimation, agent and What-If; platform expansion into child safety, elderly safety, accessibility, fire, flood and workplace modules; Room Optimizer, Scenario Generator, Chain Reaction and Safety Instructor features; tagline.

Schemas and technical choices are this document's implementation proposals; real API contracts, licenses, quotas and runtime behaviour must be verified in the first integration spike.
