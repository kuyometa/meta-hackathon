# SafeTwin AI: Roadmap

> **Event:** Meta × YTU Startup House Student Hackathon 2026
> **Case:** **A2: Health & Wellbeing** (preventive health · injury prevention · social impact)
> **Format:** Mobile app (iOS + Android, built with Expo / React Native)
> **Hackathon window:** Dec 4, 19:00 → **Dec 6, 13:00 (submission)** · pitch Dec 6, 14:00–17:00
> **Tagline:** *One scan. Endless scenarios. A safer tomorrow.*
> **Pipeline (v3):** **SAM 3.1 → SAM 3D Objects → MuJoCo physics → Muse Glimmer**

> **In this repo ([ADR-0004](../adr/0004-spec-v3-mujoco-pipeline.md)):** folders and owners follow ADR-0001 and ADR-0004 (`app/` → `frontend/`, `modules/` → `simulation/modules/`, `shared/contracts/` and `demo/` → `contracts/`). Perception and 3D run as **SAM 3 + SAM 3D Objects via fal.ai** from Computer 1 ([ADR-0003](../adr/0003-whole-room-3d-via-fal.md)); read "SAM 3.1" below as SAM 3 via fal.ai. Glimmer is self-hosted on Computer 1 ([ADR-0002](../adr/0002-local-glimmer-and-demo-deployment.md)).

---

## 1. What we are building

**SafeTwin AI is an AI-powered home safety platform for injury prevention.**
The user photographs a room with their phone. SAM 3.1 finds every object, SAM 3D Objects rebuilds each one as a textured 3D model, a real physics engine (MuJoCo) shakes the room, and a Muse Glimmer safety agent explains what happened, tests fixes and proves the difference. Earthquake is the first scenario; children, elderly people, accessibility, fire and more follow on the same digital twin.

### Why this is a health problem
- In earthquakes, many injuries come from **falling and tipping furniture and objects**, not only from building damage.
- Home accidents are a leading cause of injury for **young children** (falls, sharp edges, reachable sockets, tip-overs) and **older adults** (trips on rugs/cables, narrow passages).
- Generic checklists don't look at *your* room. People don't change behaviour until they *see* the risk in their own space.

SafeTwin AI moves safety from "read a leaflet" to **"see your own furniture fall in your own room, fix it, and verify the difference"**: a preventive-health tool for families, caregivers and institutions.

> Before quoting any statistic in the pitch, attach a source (AFAD, WHO, Ministry of Health, peer-reviewed studies). No unsourced numbers.

### Core loop (same for every hazard type)

```text
Photo  →  SAM 3.1 masks  →  SAM 3D textured objects  →  Glimmer estimates size/mass/contents
  →  user confirms  →  metric twin + collision hulls  →  MuJoCo scenario  →  independent physics check
  →  Glimmer explains + recommends  →  apply fix  →  re-run same seed & compare  →  safety report
```

---

## 2. Platform architecture: one pipeline, many modules

Two key decisions:
1. **The twin is real geometry.** Every object comes from SAM 3D Objects (textured mesh + layout), scaled to real size and given a collision model, so the simulation runs on the user's actual furniture.
2. **Earthquake is the first module, not the whole app.** Hazard-specific logic is a plug-in **Safety Module** on top of the shared pipeline.

```mermaid
flowchart TB
  subgraph App[Mobile App - Expo / React Native]
    SCAN[Photo & Upload] --> CONF[Confirm objects: size, mass, contents]
    CONF --> HUB[Module Hub]
    HUB --> VIEW[3D Viewer: three.js in WebView, SAM 3D meshes + MuJoCo playback]
    VIEW --> REPORT[Findings, Fixes & Report]
    AGUI[Agent chat]
  end

  subgraph Core[Shared Core - Backend]
    PERC[SAM 3.1: masks per object] --> REC3D[SAM 3D Objects: textured mesh + layout]
    PERC --> ATTR[Glimmer: structured size/material/mass/contents]
    REC3D --> PREP[Physics prep: metric scaling, CoACD collision hulls, mass & inertia]
    ATTR --> PREP
    PREP --> MJ[MuJoCo shake table engine]
    MJ --> VER[Independent verifier: analytic rocking model + mass sensitivity]
    MJ --> PLAY[Playback export: glTF + pose keyframes]
    AGENT[Safety Agent: Muse Glimmer + tools]
    SRC[Verified Source Library]
  end

  subgraph Modules[Safety Modules - plug-ins]
    EQ[Earthquake]
    CH[Child Safety]
    EL[Elderly / Fall Prevention]
    MORE[Accessibility, Fire, Flood, Workplace]
  end

  App <--> Core
  Modules --> AGENT
  Modules --> MJ
  AGENT --> MJ & VER & SRC
```

### 2.1 Shared core (built once)

| Layer | Responsibility |
|---|---|
| **Perception** | SAM 3.1 with text prompts (wardrobe, bookshelf, bed, TV, door, window, socket...) returns a mask, box and score per object. |
| **3D reconstruction** | SAM 3D Objects turns each masked object into a textured mesh with its layout in the room. Required for the demo; demo-room meshes are cached. |
| **Attribute estimation** | Muse Glimmer reads the photo + masks and returns structured JSON per object: type, real dimensions, material, estimated mass, contents (e.g. "top shelves full"), anchoring visible or unknown. The user confirms or edits. |
| **Physics prep** | Scale SAM 3D meshes to the confirmed real size (SAM 3D output is not metric), build collision hulls with CoACD convex decomposition, compute mass and inertia from mesh volume and confirmed mass, place on floor plane, build walls/floor/door. Output: one MJCF scene per room. |
| **Physics engine** | MuJoCo. The floor is a shake table driven by a ground-motion profile; objects collide with floor, walls and each other. Anchoring = weld/tendon to the wall. Seeded and repeatable. |
| **Independent verifier** | For every tall object, the analytic rocking-block model (Housner) predicts tip/no-tip for the same motion. Engine and analytic model must agree; if not, or if a ±20% mass change flips the result, the finding is labelled **uncertain**. |
| **Playback** | Per-frame object poses (60 fps) + the SAM 3D glTF meshes are sent to the phone and rendered in three.js inside a WebView. Same seed, same result. |
| **Safety agent runtime** | Muse Glimmer with allowlisted tools, strict JSON output, schema validation, rule-based fallback. Same runtime for all modules. |
| **Source library** | Verified guidance (AFAD, WHO, Ministry of Health and similar). Agent can only cite IDs from this list. |
| **Reports & progress** | Recommendations, completed fixes, before/after results, per-room history. |

### 2.2 Safety Module contract

Every module is a declarative package that the core loads. A new hazard type = a new module folder, not a new app.

```ts
interface SafetyModule {
  id: string;                       // "earthquake" | "child_safety" | "elderly" | ...
  title: string;
  profileInputs: ProfileField[];    // e.g. child age, mobility aid, floor number
  hazardRules: HazardRule[];        // deterministic checks on the twin (height, reach, path width...)
  simulation?: {
    engine: "physics_mujoco" | "static_rules" | "reach_and_path" | "smoke_visibility" | "water_level";
    scenarios: ScenarioPreset[];    // seeded, repeatable ground-motion profiles
    verifier?: "rocking_block";     // independent check that can reject an engine result
  };
  interventions: InterventionType[];// anchor, move, lower_heavy_items, cover_socket, remove_rug, clear_path...
  agent: {
    systemPrompt: string;
    tools: AgentToolName[];         // subset of the core allowlist
    outputSchema: "SafetyAnalysis.v1";
  };
  sourceRefs: string[];             // allowed citations from the source library
  disclaimer: string;
}
```

**Rules that keep it scalable**
- Modules never touch perception, reconstruction, the twin schema or the 3D viewer directly; they read the twin and return events/findings in shared schemas.
- All modules output the same `SafetyAnalysis` and `SimulationResult` shapes, so reports, comparisons and the UI work for free.
- Cross-module features (chain reactions, room optimizer, AI scenario generator) are built on the **agent runtime**, not inside a module.

---

## 3. Feature priorities

| Feature | Impact | Effort | Priority | Why |
|---|---|---|---|---|
| SAM 3.1 → SAM 3D → metric twin (demo room cached) | Very high | High | **P0** | The twin is the user's real furniture; strongest use of Meta models |
| Glimmer attribute estimation + user confirmation | Very high | Medium | **P0** | Structured output; gives the physics real sizes and masses |
| MuJoCo earthquake engine (shake table, tip/fall/slide, blocked exit) | Very high | Medium | **P0** | Realistic physics, strongest visual demo |
| Independent verifier (analytic model + mass sensitivity) | Very high | Low | **P0** | "The model does not hallucinate, it proves" |
| Playback on phone with real SAM 3D meshes | Very high | Medium | **P0** | What the jury sees |
| AI What-If agent (Glimmer tool calling → MuJoCo re-run) | Very high | Medium | **P0** | Depth of model use |
| Before/after comparison (same seed) | Very high | Low | **P0** | Shows measurable prevention |
| Live SAM 3D for one new object on stage | High | Medium | P1 | "This is really my object" moment; cached room stays as backup |
| Recorded ground motion (AFAD TADAS, e.g. Feb 6, 2023) as a scenario | High | Low | P1 | Emotional, local, real data; labelled as ground record, not floor motion |
| Child Safety module | High | Low | **P1 (first)** | No new physics; proves the module system |
| Elderly / Fall Prevention module | High | Low | P1 | Strong A2 fit; reuses `static_rules` |
| Chain reaction view | Very high | Low | P1 | Comes free from MuJoCo contacts (tip → hits → blocks exit) |
| AI Room Optimizer | Very high | Medium | P2 | Agent tests alternative layouts in MuJoCo |
| AI Scenario Generator, Safety Instructor, Accessibility, Fire | High | Medium-high | P2 | Roadmap |
| Flood, Workplace | Medium / High (B2B) | High | P3 | Roadmap |

**Hackathon target:** P0 complete and stable on the demo room (cached SAM 3D meshes, live MuJoCo, live Glimmer) + Child Safety module on the same twin. Everything else is roadmap in the pitch.

---

## 4. Hackathon plan

```text
Dec 4  19:00 ─┬─ Phase 0  Kickoff, contracts, model/GPU + MuJoCo + WebView spikes
              ├─ Phase 1  Vertical slice: demo photo → SAM 3.1 → SAM 3D → MuJoCo → phone (overnight)
Dec 5  11:00 ─┼─ ★ Checkpoint #1
              ├─ Phase 2  Glimmer attributes + agent tools + verifier + fixes/compare
       14:30 ─┼─ ★ Mentoring (14:30–18:00)
              ├─ Phase 3  Child Safety module + live SAM 3D object + polish
       20:00 ─┼─ ★ Checkpoint #2 → SCOPE LOCK
              ├─ Phase 4  Stabilize, cache everything, README, deck, backup video
Dec 6  10:00 ─┼─ ★ Final Checkpoint → FEATURE FREEZE
       13:00 ─┼─ ★ SUBMISSION
       14:00 ─┴─ Pitch (5 min + 5 min Q&A)
```

### Phase 0: Kickoff & spikes (first 1 to 2 hours)
- [ ] Case: **A2: Health & Wellbeing**. Scope: pipeline + earthquake + (stretch) child safety.
- [x] Repo: `frontend/` (Expo, with `frontend/viewer/` for the three.js WebView page), `backend/`, `simulation/` (with `simulation/modules/`), `contracts/`, `docs/`, `LICENSE`, `.env.example` (ADR-0001, ADR-0004).
- [ ] Freeze v1 schemas: `Room`, `Object`, `SafetyModule`, `SimulationResult`, `SafetyAnalysis`, `ComparisonResult`.
- [x] **SAM 3D spike (most critical):** done. SAM 3 + SAM 3D Objects via fal.ai, about 149 s for 7 objects, per-object GLBs with translation and scale (ADR-0003, #16, #20).
- [ ] **SAM 3.1 spike:** text-prompted masks on the demo photo.
- [ ] **MuJoCo spike:** a box of known size on a shake table must start tipping near `tan(α) · g`. This test also goes in the README as engine validation.
- [ ] **Viewer spike:** three.js page in `react-native-webview` loads a glTF and plays pose keyframes smoothly on the demo phone.
- [ ] **Glimmer spike:** image + text in, tool calling and JSON output working.
- [ ] Take the demo-room photo (good light, whole room, furniture visible).

### Phase 1: Vertical slice (overnight)
- [ ] Demo photo → SAM 3.1 masks → SAM 3D meshes (cached in `demo/`).
- [ ] Physics prep: scale meshes to confirmed sizes, CoACD hulls, mass/inertia, MJCF scene with floor, two walls, door.
- [ ] MuJoCo earthquake run with one seeded scenario; export poses at 60 fps.
- [ ] App: Home → Photo (or demo room) → Confirm objects → Module hub → 3D viewer playback → Results.
- [ ] Rule-based fallback for recommendations.

### Phase 2: Real AI + verification + fixes
- [ ] Glimmer attribute estimation (size, material, mass, contents) → confirm screen.
- [ ] Verifier: analytic rocking model per tall object + ±20% mass sensitivity → `agree / uncertain` badge.
- [ ] Interventions: `anchor` (weld to wall), `move_object`, `lower_heavy_items` → re-run same seed → compare.
- [ ] Glimmer agent tools: `get_room_summary`, `list_modules`, `run_simulation`, `get_events`, `verify_run`, `apply_intervention`, `compare_runs`, `get_sources`, `create_recommendation_plan`.
- [ ] Module loader: earthquake runs through the `SafetyModule` contract.

### Phase 3: Child Safety + live moment + polish
- [ ] Child Safety module: profile (child age) → `static_rules` on the same twin → agent recommendations → markers in 3D.
- [ ] Live SAM 3D for one new object on stage (if Phase 0 latency allows); cached room stays the backup.
- [ ] Optional: AFAD TADAS ground-motion record as a scenario.
- [ ] Source badges (`Live AI / Cached / Demo data / Rule-based`), verifier badges, disclaimers, privacy note.

### Phase 4: Stabilize & ship
- [ ] Full flow works offline with the demo room (cached meshes + cached MuJoCo runs for every scenario and fix).
- [ ] Build installed on the demo phone + screen mirroring tested; Expo web build as a backup path.
- [ ] README: project, A2 fit, how to run, architecture, **Model Usage**, physics validation, limits, license.
- [ ] Pitch deck (8–15 slides, cover says **A2: Health & Wellbeing**), backup demo video.

### Phase 5: Submit & pitch
- [ ] Feature freeze 10:00, submit before 13:00, rehearse ≥ 3 times.

---

## 5. Team ownership

| Person | Owns |
|---|---|
| **A: Perception, 3D & backend** | SAM 3.1 and SAM 3D adapters, mesh scaling, CoACD, demo caches, API, contracts, Glimmer adapter and agent runtime |
| **B: Physics & simulation** | MuJoCo scene builder (MJCF), shake table, scenarios, interventions, verifier, pose export, 3D viewer playback, before/after |
| **C: Product / UX / pitch** | App flow & screens, object confirmation UI, Glimmer prompts & copy, Child Safety rules, source library, deck, demo script, QA |

---

## 6. Demo script (90–120 s)

1. **Problem (10 s):** "Your building can survive an earthquake and your room can still hurt you. Everyone says 'anchor your furniture', nobody shows you which piece and why."
2. **Photo (15 s):** Open the demo room; SAM 3.1 outlines each object; SAM 3D turns them into 3D one by one.
3. **Confirm (10 s):** Glimmer's estimates appear ("wardrobe, ~2.2 m, top shelves full"); one tap to confirm.
4. **Earthquake (25 s):** Run the scenario in MuJoCo; the user's own bookshelf tips and blocks the door, the wardrobe falls onto the bed. Badge: **physics verified**.
5. **Agent (15 s):** Glimmer explains with a verified source and proposes fixes.
6. **Fix & compare (20 s):** "Anchor the wardrobe" → same seed → it stays standing, exit stays clear.
7. **Same twin, new module (15 s):** Switch to **Child Safety**, "2 years old" → reachable socket, sharp edge highlighted. *One scan, endless scenarios.*
8. **Close (10 s):** Safety report + roadmap.

---

## 7. Guardrails (apply to every module)

- Prevention and awareness tool, **not** a medical device, structural assessment or professional inspection.
- SAM 3D geometry is approximate and not metric; real size comes from the user-confirmed dimensions. Mass is an estimate; if a ±20% mass change flips a result, it is shown as uncertain.
- Unknowns (anchoring, materials, hidden contents) are shown as unknown; the user confirms the twin.
- Simulations are seeded and simplified; wording is "observed in this scenario", never "will happen". Ground-motion records are ground records, not the motion of a specific floor.
- Agent cites only the verified source library; output is schema-validated; rule fallback on failure.
- Room photos are private: not stored by default, provider disclosed at upload, no keys in the app bundle.
- Profile data (child age, mobility needs) is user-declared and used only to adapt recommendations.

---

## 8. After the hackathon

### Product expansion (module by module)
1. **Elderly / Fall Prevention** → caregivers, home-care services, nursing homes.
2. **AI Room Optimizer** → "Optimize My Room" with budget and "don't move" constraints, each layout tested in MuJoCo.
3. **Accessibility** → wheelchair path testing with verified measurements.
4. **Fire** → smoke-visibility and evacuation training.
5. **Chain reactions & AI Scenario Generator** across all modules.
6. **Flood**, then **Workplace Safety** (B2B, OHS teams).
7. Re-scan verification: confirm a visible fix was made (visible change only).
8. Multi-photo or video capture for better SAM 3D geometry and room layout.

### Business model
| Segment | Model |
|---|---|
| Families / individuals | Freemium → premium (multiple rooms, all modules, history) |
| Caregivers, home-care, nursing homes | Subscription per facility / per resident |
| Schools, dormitories, kindergartens | Annual institutional license |
| Municipalities, NGOs, disaster programs | Program license (social impact deployments) |
| Insurers | Partnership / prevention programs (with privacy safeguards) |
| Companies / OHS firms | Workplace module, per-site license |

### Validation steps
- Pilot with parents of young children and with a care home or home-care provider.
- Measure: fixes completed per user, re-scan rate, willingness to upload room photos.
- Validate the physics against shake-table literature and expert review of each module's rules before public release.
