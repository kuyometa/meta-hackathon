# SafeTwin AI — Hackathon Project Specification

> **Version:** 2.0 · **Updated:** December 5, 2026 · **Event:** Meta × YTU Startup House Student Hackathon 2026  
> **Selected case:** **A2: Health & Wellbeing** (preventive health · injury prevention · social impact)  
> **Format:** Mobile app — iOS + Android (Expo / React Native)  
> **Product summary:** An AI-powered home safety platform for injury prevention. The user scans a room with their phone, the app builds a digital twin, and an AI safety agent finds, simulates and helps fix the hazards that cause injuries at home. Earthquake is the first module; child safety, elderly fall prevention, accessibility, fire, flood and workplace safety plug into the same core.  
> **Tagline:** *One scan. Endless scenarios. A safer tomorrow.*  
> **Related:** [Roadmap](roadmap.md) · [Team & Git Guide](SafeTwin-AI-Team-Guide.md)

---

## 1. Purpose of this document and decision summary

This document collects the product, UX, architecture, AI integration, safety, demo and business decisions the team follows for SafeTwin AI during the hackathon. It is based on the **Student Hackathon Technical Brief**, the **Student Hackathon Rulebook**, the earlier ideation conversations and the platform/module expansion ideas. Model API access, naming and quotas must be verified on the team's own accounts; the interfaces below are the product's internal contract, not a verified provider API schema.

### Key decisions (v2)

| Decision | Choice |
|---|---|
| Challenge case | **A2: Health & Wellbeing** |
| Application format | Native mobile app (iOS + Android) with Expo / React Native; Expo web build only as a backup |
| Product framing | Preventive health / home injury prevention / social impact — not an education product |
| Architecture | One shared core (scan → twin → 3D → agent → report) + pluggable **Safety Modules** |
| Hackathon modules | **Earthquake** (P0) and **Child Safety** (P1, first stretch goal) |
| Core AI | Muse Glimmer as a tool-calling safety agent; SAM 3.1 perception; SAM 3D Objects for hero assets |

### One-sentence product promise

**SafeTwin AI lets people scan their own living space once, see which objects and layouts could injure them or their family in different scenarios, fix the most important risks and verify the difference — all on their phone.**

### Product principles

1. **Prevention, not diagnosis or certification.** SafeTwin AI is an awareness and prevention tool. It is not a medical device, a structural engineering assessment, a professional safety inspection or an earthquake prediction.
2. **Real space, verifiable digital twin.** Estimates from the photo are confirmed by the user; unknown dimensions, anchoring and materials are never shown as known.
3. **One core, many modules.** Every hazard type is a module on top of the same twin, viewer and agent. Adding a hazard must not require rewriting the app.
4. **Narrow, polished MVP; broad platform vision.** The demo completes one room with earthquake (and, if time allows, child safety) end-to-end. Other modules are roadmap.
5. **AI at the center of the workflow.** Glimmer reasons over the twin and simulation results, calls safe tools and produces structured, sourced recommendations. AI does not replace deterministic geometry, physics or rule checks.
6. **Honesty in the live demo.** Live model calls, cached output, demo data and rule-based fallback are always labelled.
7. **Action-oriented.** The user doesn't just see a hazard: they pick a fix, re-run the same scenario and track what they've completed.

---

## 2. Hackathon fit and submission constraints

### Case selection

**A2: Health & Wellbeing** — "applications for preventive health, patient tracking, healthy living and mental health." SafeTwin AI targets **preventive health** through home injury prevention for vulnerable groups (children, older adults, people with mobility needs) and disaster-related injuries. The cover slide must state: **A2: Health & Wellbeing**.

### Application format

The deliverable is a working **mobile app** (iOS and/or Android — both accepted by the brief). The demo runs on a real phone, mirrored to the projector. A simple website, landing page or presentation alone is not accepted. The user must be able to scan/upload or open the demo room, confirm the twin, run a module, see results and apply a fix.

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
| Technical execution & working demo | Stable on-device flow: scan → twin → simulate → recommend → fix → compare |
| Depth of model use | Glimmer tool calling + structured output + retrieval from a verified source library; SAM 3.1 detection; SAM 3D asset |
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

- The full flow completes on a phone **without external services** (demo room + fallback).
- The user can confirm/edit detected objects in the twin.
- At least one seeded earthquake scenario runs in the on-device 3D view.
- At least two actionable, sourced recommendations; user can mark them done.
- At least one before/after comparison under identical conditions.
- **Stretch:** the same twin runs the Child Safety module with a different profile — proving the module system.
- Model usage, fallback source and simulation limits are visible in the app.

---

## 4. Scope and priorities

### P0 — Mandatory for the demo

1. Mobile app with the core flow; demo room available offline.
2. Camera capture / gallery upload (optional) and a bundled demo room.
3. Object detection: SAM 3 via fal.ai (live from Computer 1, cached for the demo room), or a clearly labelled editable fixture (ADR-0003).
4. Twin editor: user confirms/edits objects, positions and dimensions.
5. On-device 3D scene of the **whole room**: one SAM 3D GLB per object via fal.ai, a box per object as fallback, each with a source label (ADR-0003).
6. **Module system:** module hub + generic `SafetyModule` contract; earthquake runs through it (not hard-coded).
7. **Earthquake module:** seeded synthetic shake; events `wobble / slide / tip / fall / path_obstructed`.
8. Glimmer safety agent: tool calling + schema-validated analysis; rule-based fallback.
9. Recommendations with rationale, uncertainty, source and "mark as done".
10. Before/after comparison with the same scenario and seed.
11. Safety boundary, uncertainty, privacy note and source badges.

### P1 — If time allows (in this order)

1. **Child Safety module** (profile: child age → reach height, sharp edges, sockets, tip-over, small objects, open windows) using the `static_rules` engine.
2. Elderly / Fall Prevention module (rugs, cables, narrow passages, reach) — same engine.
3. Chain reaction view (tip-over → blocked exit → harder evacuation).
4. Drag-to-move objects in the 3D view.
5. Shareable session report without personal images.

### P2 / P3 — Post-hackathon (see roadmap)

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
  → Scan room (camera) / pick from gallery / open demo room
  → Detection & 3D build (live / cached / demo badge)
  → Twin editor: confirm objects, positions, dimension confidence
  → Module hub: Earthquake · Child Safety · (locked: Elderly, Accessibility, Fire, Flood, Workplace)
  → Module profile (e.g. scenario intensity, child age)
  → Run analysis / simulation in the 3D view
  → Findings: simulation observations + AI recommendations
  → Apply a fix → re-run same scenario → compare
  → Safety report & completed actions
```

Bottom tab bar: **Home · Scan · Simulate · Agent · Reports**.

### Screens

#### 5.1 Home
- Name, tagline, short "prevention tool, not a professional inspection" note.
- Primary CTA **Scan a room**; secondary **Try the demo room**.
- Recent rooms and progress (completed fixes).

#### 5.2 Scan
- Camera capture with framing tips; gallery upload; demo room.
- Before upload: clear notice of what is sent to which model provider and that photos are not stored by default.
- Progress steps (detection → masks → 3D) and source badge `live / cached / demo / fallback`.
- On failure: friendly message + "Retry" + "Continue with demo room". No stack traces.

#### 5.3 Twin editor
- Detected objects list + overlay on the photo: label, category, confidence.
- Rename, remove, add, reposition; set approximate room size or a reference length.
- Unknowns (anchored? material? exact size?) shown explicitly as unknown.

#### 5.4 Module hub
- Cards per module with status: **Available**, **Beta**, **Coming soon**.
- Each module shows what it checks and what it does not.

#### 5.5 Simulation / analysis view
- On-device 3D room: orbit, pinch-zoom, tap an object for details.
- Earthquake: scenario selector ("Light / Moderate / Strong training shake" — not magnitudes), play / pause / replay, reduced-motion option.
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
| 3D view | `@react-three/fiber/native` + `expo-gl` (Three.js) | Room, objects, hazard markers, playback |
| Physics | Backend-computed events + on-device keyframed playback; on-device physics (e.g. cannon-es) only if the spike is stable | Repeatable shake results |
| API | Python FastAPI (or Node) | Keys, model adapters, module loader, validation |
| AI orchestration | Muse Glimmer, **self-hosted** from open weights on Computer 1's GPU, behind a provider adapter (ADR-0002) | Tool calling, structured safety analysis |
| Perception | SAM 3 via fal.ai adapter (ADR-0003) | Object detection & masks |
| 3D assets | SAM 3D Objects via fal.ai adapter (ADR-0003) | Approximate per-object meshes for the whole room |
| Data | In-memory/session store for MVP; Supabase/Postgres later | Rooms, sessions, fixes, reports |
| Deployment | Backend + local Glimmer server on Computer 1; dev/preview build on the demo phone over the same Wi-Fi or a hotspot; bundled demo room as offline backup (ADR-0002) | Live demo |

> Validate the **mobile 3D path on a real device** and **model access** in the first hours. No critical path may depend on an unreachable service.

### Component diagram

```mermaid
flowchart TB
  subgraph App[Mobile App - Expo / React Native]
    SCAN[Scan & Upload] --> TWIN[Twin Editor]
    TWIN --> HUB[Module Hub]
    HUB --> VIEW[3D View + Playback]
    VIEW --> FIND[Findings, Fixes & Report]
    AGUI[Agent Chat]
  end

  subgraph Core[Backend Core]
    API[SafeTwin API v1]
    PERC[SAM 3.1 Adapter]
    REC3D[SAM 3D Adapter]
    TWINSVC[Twin Service]
    LOADER[Module Loader]
    ENG[Engines: physics_shake, static_rules, ...]
    AGENT[Agent Runtime: Glimmer + tools]
    FB[Rule-based Fallback]
    SRC[Verified Source Library]
    STORE[Session Store]
  end

  subgraph Modules[Safety Modules]
    EQ[earthquake]
    CH[child_safety]
    MORE[elderly, accessibility, fire, flood, workplace ...]
  end

  App <--> API
  API --> PERC & REC3D & TWINSVC & LOADER & AGENT & STORE
  LOADER --> Modules
  Modules --> ENG
  AGENT --> ENG & SRC & FB
```

### Module boundaries

- **App:** knows nothing about providers, keys or prompts; talks only to API v1. Renders any module's results through shared components.
- **Model adapters:** convert provider formats into SafeTwin schemas; own timeouts, retries and fallback.
- **Twin service:** single source of truth for `Room` and `Object[]`; every module reads from it.
- **Module loader:** discovers module definitions, validates them, exposes them to the app and agent.
- **Engines:** deterministic and seeded. Modules choose an engine; engines never call AI.
- **Agent runtime:** one runtime for all modules; each module supplies its prompt, tool subset and allowed sources. Glimmer cannot invent events or silently change geometry.
- **Fallback:** fixtures and rule results use the same schemas, marked by `source`.

### 6.1 Safety Module contract

A new hazard type = a new folder in `modules/`, not a new app.

```ts
interface SafetyModule {
  id: string;                         // "earthquake" | "child_safety" | "elderly" | ...
  version: string;                    // "1.0.0"
  title: string;
  status: "available" | "beta" | "coming_soon";
  profileInputs: ProfileField[];      // e.g. { key: "childAgeYears", type: "number", min: 0, max: 12 }
  hazardRules: HazardRule[];          // deterministic checks on the twin
  engine: "physics_shake" | "static_rules" | "reach_and_path" | "smoke_visibility" | "water_level";
  scenarios?: ScenarioPreset[];       // seeded, repeatable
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
- Modules never touch perception, the twin schema or the 3D viewer.
- All modules return `ModuleRunResult` and `SafetyAnalysis` — reports, comparisons and UI work automatically.
- Cross-module features (chain reactions, Room Optimizer, Scenario Generator, Safety Instructor) live in the agent runtime, not inside modules.
- New engines are added only when a module truly needs new behaviour (fire, flood); child, elderly and accessibility reuse `static_rules` / `reach_and_path`.

### Planned modules

| Module | Engine | Profile inputs | Example rules / events | Status |
|---|---|---|---|---|
| `earthquake` | `physics_shake` | scenario intensity | tip, fall, slide, path_obstructed | P0 |
| `child_safety` | `static_rules` | child age | within reach + sharp edge, reachable socket, unstable TV, small objects, open window | P1 |
| `elderly` | `static_rules` | mobility aid, vision | rug/cable trip hazards, narrow passage, high shelf reach | P1 |
| `accessibility` | `reach_and_path` | wheelchair width, turning radius | door clearance, turning space, path width | P2 |
| `fire` | `smoke_visibility` | occupants, location of fire | exit visibility, blocked route, evacuation decisions | P2 |
| `flood` | `water_level` | water height | electronics/valuables below level, blocked access | P3 |
| `workplace` | `static_rules` + `physics_shake` | site type | falling materials, blocked aisles | P3 |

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
  "transform": { "position": [1.2, 0.0, -0.4], "rotation": [0, 0, 0], "scale": [1, 1, 1] },
  "dimensionsM": { "width": 0.8, "height": 1.9, "depth": 0.3, "source": "user_estimate", "confidence": 0.4 },
  "physics": { "massKg": null, "anchored": "unknown", "mobility": "static" },
  "attributes": { "sharpEdges": "unknown", "electrical": false, "heightFromFloorM": 0.0 },
  "asset": { "kind": "primitive|glb|sam3d", "url": null }
}
```

`anchored` is `yes|no|unknown` (default `unknown`). `attributes` is an open map that modules can read (e.g. `sharpEdges`, `electrical`); unknown values stay `unknown`.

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
| `POST /api/v1/rooms/analyze` | Image → objects (SAM 3.1 or fixture) |
| `PUT /api/v1/rooms/{sessionId}` | Save user-confirmed twin |
| `POST /api/v1/objects/{objectId}/asset` | SAM 3D asset or primitive fallback |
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
  "modelRun": { "provider": "sam31-adapter", "status": "ok|degraded|mock", "latencyMs": 1200 }
}
```

Errors: `400` invalid input · `413` too large · `422` unresolvable · `429` rate limit · `502/504` provider error/timeout. The app offers retry and the demo room.

### 7.5 Module run — `POST /api/v1/modules/{moduleId}/run`

Request (earthquake):

```json
{
  "apiVersion": "v1",
  "sessionId": "sess_123",
  "profile": {},
  "scenario": {
    "id": "shake_training_medium_v1",
    "label": "Moderate training shake",
    "durationSec": 5,
    "groundMotion": { "type": "synthetic_sine", "amplitudeM": 0.025, "frequencyHz": 1.5, "seed": 42 }
  },
  "interventions": []
}
```

Request (child safety):

```json
{ "apiVersion": "v1", "sessionId": "sess_123", "profile": { "childAgeYears": 2 }, "interventions": [] }
```

Shared response — `ModuleRunResult`:

```json
{
  "runId": "run_123",
  "moduleId": "earthquake",
  "engine": "physics_shake",
  "source": "engine|deterministic_demo",
  "scenario": { "id": "shake_training_medium_v1", "seed": 42 },
  "events": [
    { "objectId": "obj_01", "event": "tip", "timeSec": 2.1, "severity": "high", "evidence": "engine_observed" }
  ],
  "findings": [
    { "objectId": "obj_07", "rule": "reachable_socket", "severity": "medium", "evidence": "rule_check", "detail": "Socket at 0.3 m is within reach for age 2 profile." }
  ],
  "playback": { "keyframesUrl": null },
  "summary": { "eventCount": 1, "findingCount": 1, "blockedRoutes": ["door_01"], "limitations": ["Simplified model for prevention awareness."] }
}
```

`events` come from simulation engines, `findings` from rule engines; a module may return either or both. Same input + seed → same result.

### 7.6 Agent analysis — `POST /api/v1/agent/analyze`

Inputs: module id, profile, confirmed twin summary, `ModuleRunResult`, allowed interventions, allowed source IDs.

```json
{
  "apiVersion": "v1",
  "moduleId": "earthquake",
  "source": "muse_glimmer|rule_fallback|demo",
  "headline": "Anchor the bookshelf next to the door",
  "observations": [
    { "objectId": "obj_01", "text": "In this scenario the bookshelf tipped over and blocked the door.", "basis": "simulation_event", "confidence": "medium" }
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
  "disclaimer": "Prevention awareness tool — not a professional safety or structural assessment."
}
```

### 7.7 Comparison — `POST /api/v1/modules/{moduleId}/compare`

- Same module, scenario, seed, engine, profile and room scale; only `interventions[]` differ.
- Response: event/finding diff + assumptions used.
- Interventions are counterfactual assumptions (e.g. `anchor_assumed`), not claims that a real fix was installed.

### Error envelope

```json
{ "error": { "code": "MODEL_TIMEOUT", "message": "Image analysis could not be completed right now.", "retryable": true, "fallbackAvailable": true, "requestId": "req_abc" } }
```

No stack traces, keys or internal details in client responses. No raw photos or personal prompts in logs.

---

## 8. AI and model usage plan

### Muse Glimmer — safety agent

1. Translates natural-language questions into allowed module/scenario/intervention intents.
2. Calls allowlisted tools: `get_room_summary`, `list_modules`, `run_module`, `get_run_results`, `apply_intervention`, `compare_runs`, `get_sources`, `create_recommendation_plan`.
3. Relates events/findings to the room context and the verified source library (retrieval).
4. Produces schema-validated recommendations, uncertainty and a follow-up question.
5. Never presents something the engine didn't compute as a real event; asks or states uncertainty when data is missing.

**Permissions:** no arbitrary code, URLs or unbounded parameters. Every tool call is validated (schema, permissions, ranges) by the backend.

**Future agent features (built on the same runtime):** Room Optimizer (generate layouts → run modules → rank by criteria, respecting budget and "don't move" items), Scenario Generator, Chain Reactions, Safety Instructor.

### SAM 3 (via fal.ai) — perception
- Per ADR-0003 the hosted model is SAM 3, labelled as such.
- Detect and segment visible objects (bookshelf, TV, wardrobe, table, bed, sockets, rugs, cables, door/window).
- Output is candidates; the user confirms the final twin.

### SAM 3D Objects (via fal.ai) — approximate 3D
- Per-object meshes for the whole room from SAM 3 masks (ADR-0003); a deterministic layout fix cleans placement; no guarantee of hidden surfaces or real dimensions.
- Primitive/GLB fallback with a visible source label.

### Muse Image
- Concept visuals and pitch imagery only; never a substitute for the working demo. Sources noted in docs.

### Deterministic responsibilities (no AI)
- Coordinate transforms, rule checks (reach heights, path widths), scenario limits and simulation runs.
- Before/after uses the same engine and parameters.
- Safety guidance text comes from the verified source library; the model cannot invent sources.

### Guardrails
- Output validated with Pydantic/Zod; one repair attempt, then fallback.
- `sourceRefs` limited to server-defined IDs.
- Text inside images or user notes is not treated as instructions.
- Profile data (child age, mobility aid) is user-declared, used only to adapt recommendations; no inference about people from photos.
- Recommendations are never framed as medical advice or professional inspection.

---

## 9. Fallback and resilience

Fallback is an explicit, labelled operating mode — not a way to hide errors.

1. **Live:** model call succeeds and is validated.
2. **Cached:** previously generated valid output for the same demo image.
3. **Demo fixture:** bundled demo room and analyses (shipped inside the app).
4. **Rule fallback:** deterministic recommendation templates per module.
5. **Core-only:** if the backend is unreachable, the app plays bundled demo results for the demo room.

- Same schemas in all modes; every response has `source` and `modelRun.status`.
- UI badges: **Live AI · Cached · Demo data · Rule-based**.
- Timeouts ~15–25 s with limited retries; the demo room is always one tap away.

### Early technical risks to test

- Does `@react-three/fiber/native` + `expo-gl` render and animate smoothly on the demo phone?
- Does the self-hosted Glimmer fit 8 GB VRAM with acceptable latency (ADR-0002)? Do SAM 3.1 / SAM 3D access, endpoints and quotas work?
- Can SAM 3D output (format, scale, texture) load on device?
- Can the phone reach the backend on venue Wi-Fi? Is there a hotspot backup?
- Does the full P0 flow complete with the network off?

---

## 10. Simulation and accuracy limits

### Earthquake shake model

A seeded synthetic training signal, e.g.

\[
x_g(t) = A \sin(2\pi f t + \phi)
\]

Amplitude, frequency and phase are **synthetic parameters**; they do not map to magnitude, ground acceleration or real shaking. Objects use approximate mass, geometry, friction and anchoring assumptions. The UI says "observed in this simplified scenario", never "will happen".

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
- Keys only in backend secrets — never in the repo, screenshots or the app bundle.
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

- Calm, caring, health-oriented look — reassuring, not fear-driven.
- Light/dark themes; calm teal/blue primary; risks in measured amber/red with icons.
- Every risk comes with a reason and a fix. One clear primary action per screen.
- Labels: "AI recommendation", "Simulation observation", "Rule finding", "Confirmed by you".

**Sample copy**
- Headline: **Scan your space. See the risk. Prevent the injury.**
- Sub: "Scan a room or try the demo. SafeTwin finds what could hurt you or your family — and helps you fix it."
- Boundary: "SafeTwin is a prevention awareness tool. It is not a medical, structural or professional safety assessment."
- Fallback badge: "Demo data — no live model call was made."
- Uncertainty: "We can't tell from this photo whether this furniture is anchored."

---

## 13. Demo script (90–120 s inside the 5-minute pitch)

1. **Problem (10 s):** "Most earthquake injuries come from furniture, and many child injuries happen at home — but no checklist looks at *your* room."
2. **Scan (15 s):** On the phone, open the demo room (or a pre-tested photo); objects appear; confirm them. Show the source badge.
3. **Earthquake (25 s):** Run the moderate training shake — bookshelf tips and blocks the door.
4. **Agent (15 s):** Glimmer explains the risk with a verified source and proposes fixes. If not live, the fallback badge stays visible.
5. **Fix & compare (20 s):** Anchor the bookshelf → same seed → exit stays clear.
6. **Same scan, new module (20 s):** Switch to **Child Safety**, enter "2 years" → reachable socket, sharp table edge, unstable TV highlighted. *One scan, endless scenarios.*
7. **Close (10 s):** Safety report; roadmap of upcoming modules.

### Demo safety plan
- Run the app on the presentation phone with screen mirroring tested at the venue.
- Demo room and results bundled in the app; backend reachable via venue Wi-Fi with a hotspot backup.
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
- Is model + 3D cost per scan compatible with a free tier?
- Which module drives retention (earthquake is seasonal; child/elderly safety is continuous)?

Market sizes must be cited with source and date; prefer a clear first segment (parents of young children) and a pilot plan over unsourced totals.

### Differentiation
Not "the first earthquake simulator". The difference: phone-based scan → user-confirmed twin → **multiple safety modules on the same twin** → tool-calling agent with sourced recommendations → verified before/after. Competitor research must be updated and claims sourced before the pitch.

---

## 15. Risk register

| Risk | Impact | Early signal | Mitigation |
|---|---|---|---|
| Mobile 3D performance/compatibility | Demo stutters or crashes | Low FPS or GL errors on device | Early device spike; primitives; keyframed playback; Expo web backup |
| Model API access/latency | Live AI fails | First call fails or is slow | Mock-first, cache, bundled fixtures |
| SAM 3D asset format/quality | 3D integration stalls | Mesh won't load on device | One hero object only; GLB/primitive fallback |
| Unscaled single photo | Wrong rules/physics | Room size unknown | User dimensions/reference; uncertainty labels |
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
app/                          # Expo / React Native mobile app
backend/                      # API, adapters, agent runtime, engines, module loader
modules/
  earthquake/                 # module.json, rules, scenarios, prompt, sources
  child_safety/
shared/contracts/             # schemas & TS/Pydantic types
demo/                         # demo room, fixtures, cached outputs
docs/
  SafeTwin-AI-Project-Specification.md
  SafeTwin-AI-Team-Guide.md
  roadmap.md
  model-usage.md
```

README sections:
1. Project and **A2: Health & Wellbeing** fit.
2. Problem and solution.
3. Demo: how to install/run the app (Expo Go / dev build / APK) and the demo flow.
4. Running locally (app + backend).
5. Architecture, data flow and the **Safety Module system** (how to add a module).
6. **Model Usage:** Glimmer, SAM 3.1, SAM 3D, Muse Image — where and how; versions/providers as verifiable; fallback; what AI does not do.
7. Privacy and safety limits.
8. Team roles.
9. License and third-party attributions.
10. Screenshots and known limitations.

`.env.example`: `GLIMMER_BASE_URL=`, `GLIMMER_MODEL=`, `FAL_KEY=` (SAM 3 + SAM 3D via fal.ai, Computer 1 only, ADR-0003), `MODEL_PROVIDER=`, `DATABASE_URL=`, `EXPO_PUBLIC_API_URL=`. No real keys. (Updated per ADR-0002.)

---

## 17. Definition of done

P0 is done when:

- The app installs and opens on the demo phone; no blank or crashed screens in the main flow.
- The demo room flow completes with the network off.
- Source badges are visible wherever results appear.
- Earthquake runs through the generic module contract; the simulation can pause/replay with the same seed.
- At least one recommendation can be marked done, and a before/after comparison is shown.
- Copy separates AI recommendation, simulation observation, rule finding and user-confirmed data.
- Privacy, safety and simplification notes are visible on the results screen.
- Public repo, license, README (incl. Model Usage) and deck are submitted before 13:00.
- The demo has been rehearsed at least three times on the presentation phone.

---

## 18. Sources and assumptions

- **Student Hackathon 2026 Technical Brief:** A1–A4 cases (A2: preventive health, patient tracking, healthy living, mental health); accepted formats (iOS, Android, Web, Mac); start/submission times; Muse Glimmer preference; team-provided keys; jury criteria; repo, README/Model Usage, 8–15 slides and live-demo requirements.
- **Student Hackathon Rulebook:** schedule, mandatory checkpoints/mentoring, 5 + 5 minute presentation format.
- **Ideation conversations:** SafeTwin AI name; SAM 3.1 detection; SAM 3D objects; Glimmer agent and What-If; platform expansion into child safety, elderly safety, accessibility, fire, flood and workplace modules; Room Optimizer, Scenario Generator, Chain Reaction and Safety Instructor features; tagline.

Schemas and technical choices are this document's implementation proposals; real API contracts, licenses, quotas and runtime behaviour must be verified in the first integration spike.
