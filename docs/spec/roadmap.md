# SafeTwin AI — Roadmap

> **Event:** Meta × YTU Startup House Student Hackathon 2026
> **Case:** **A2: Health & Wellbeing** (preventive health · injury prevention · social impact)
> **Format:** Mobile app (iOS + Android, built with Expo / React Native)
> **Hackathon window:** Dec 4, 19:00 → **Dec 6, 13:00 (submission)** · pitch Dec 6, 14:00–17:00
> **Tagline:** *One scan. Endless scenarios. A safer tomorrow.*

---

## 1. What we are building

**SafeTwin AI is an AI-powered home safety platform for injury prevention.**
The user scans a room with their phone, the app turns it into a digital twin, and an AI safety agent finds, simulates and helps fix the hazards that cause injuries at home — starting with earthquakes and expanding to children, elderly people, accessibility, fire and more.

### Why this is a health problem
- Most injuries in earthquakes are caused by **falling and tipping furniture**, not collapsing buildings.
- Home accidents are a leading cause of injury for **young children** (falls, sharp edges, reachable sockets, tip-overs) and **older adults** (trips on rugs/cables, narrow passages).
- Generic checklists don't look at *your* room. People don't change behaviour until they *see* the risk in their own space.

SafeTwin AI moves safety from "read a leaflet" to **"see the danger in your own room, fix it, and verify the difference"** — a preventive-health tool for families, caregivers and institutions.

> Before quoting any statistic in the pitch, attach a source (AFAD, WHO, Ministry of Health, etc.). No unsourced numbers.

### Core loop (same for every hazard type)

```text
Scan  →  Digital twin  →  Choose a safety module  →  Analyze / simulate
  →  AI explains risks + recommends fixes  →  Apply a fix  →  Re-run & compare  →  Safety report
```

---

## 2. Platform architecture: one core, many modules

The key design decision: **earthquake is the first module, not the whole app.** Everything hazard-specific is a plug-in **Safety Module** on top of a shared core. Adding "Child Safety" or "Fire" later must not require changes to scanning, the digital twin, the 3D viewer or the agent runtime.

```mermaid
flowchart TB
  subgraph App[Mobile App - Expo / React Native]
    SCAN[Scan & Upload] --> TWIN[Digital Twin Editor]
    TWIN --> HUB[Module Hub]
    HUB --> VIEW[3D Viewer + Simulation Player]
    VIEW --> REPORT[Recommendations & Report]
  end

  subgraph Core[Shared Core - Backend]
    PERC[Perception: SAM 3.1] --> TWINSVC[Twin Service: Room + Objects]
    REC3D[3D Assets: SAM 3D Objects] --> TWINSVC
    AGENT[Safety Agent Runtime: Muse Glimmer + tools]
    SIM[Simulation Engines]
    SRC[Verified Source Library]
  end

  subgraph Modules[Safety Modules - plug-ins]
    EQ[Earthquake]
    CH[Child Safety]
    EL[Elderly / Fall Prevention]
    AC[Accessibility]
    FI[Fire]
    FL[Flood]
    WP[Workplace]
  end

  App <--> Core
  Modules --> AGENT
  Modules --> SIM
```

### 2.1 Shared core (built once)

| Layer | Responsibility |
|---|---|
| **Perception** | SAM 3.1 detects and segments objects in the room photo. |
| **Digital twin** | One `Room` + `Object[]` model used by every module. User confirms labels, positions, dimensions. Unknowns stay `unknown`. |
| **3D assets** | SAM 3D Objects for hero objects; primitives/GLB fallback with a source label. |
| **Simulation engines** | Pluggable: `physics_shake` (earthquake), `static_rules` (child/elderly — no physics needed), `reach_and_path` (accessibility), later `smoke_visibility`, `water_level`. |
| **Safety agent runtime** | Muse Glimmer with allowlisted tools, strict JSON output, schema validation, rule-based fallback. Same runtime for all modules; each module supplies its own criteria, tools and prompts. |
| **Source library** | Verified guidance (AFAD, WHO, Ministry of Health, OSHA-like sources). Agent can only cite IDs from this list. |
| **Reports & progress** | Recommendations, completed fixes, before/after results, per-room safety history. |

### 2.2 Safety Module contract

Every module is a declarative package that the core loads. A new hazard type = a new module folder, not a new app.

```ts
interface SafetyModule {
  id: string;                       // "earthquake" | "child_safety" | "elderly" | ...
  title: string;
  profileInputs: ProfileField[];    // e.g. child age, mobility aid, number of occupants
  hazardRules: HazardRule[];        // deterministic checks on the twin (height, reach, path width...)
  simulation?: {
    engine: "physics_shake" | "static_rules" | "reach_and_path" | "smoke_visibility" | "water_level";
    scenarios: ScenarioPreset[];    // seeded, repeatable
  };
  interventions: InterventionType[];// allowed fixes: anchor, move, cover_socket, remove_rug, clear_path...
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
- Modules never touch perception, the twin schema or the 3D viewer directly — they read the twin and return events/findings in shared schemas.
- All modules output the same `SafetyAnalysis` and `SimulationResult` shapes, so reports, comparisons and the UI work for free.
- Cross-module features (chain reactions, room optimizer, AI scenario generator) are built on the **agent runtime**, not inside a module.

---

## 3. Feature priorities

| Feature | Impact | Effort | Priority | Why |
|---|---|---|---|---|
| Shared core: scan → twin → 3D → report | Very high | Medium | **P0** | Everything depends on it |
| Earthquake module (furniture tip-over, blocked exit) | Very high | Medium | **P0** | Strongest visual demo |
| AI What-If agent (Glimmer tool calling) | Very high | Medium | **P0** | Depth of model use |
| Before/after comparison | Very high | Low | **P0** | Shows measurable prevention |
| Child Safety module | High | Low | **P1 (first)** | No new physics; proves the module system in the demo |
| Elderly / Fall Prevention module | High | Low | P1 | Strong A2 fit; reuses `static_rules` engine |
| Chain reaction simulation | Very high | Medium | P1 | Tip-over → blocked exit → harder evacuation |
| AI Room Optimizer ("Optimize My Room") | Very high | Medium | P2 | Agent tests alternative layouts against criteria |
| AI Scenario Generator (natural language) | High | Medium | P2 | "What if there's a quake while I sleep?" |
| AI Safety Instructor (adaptive, game-like) | High | Medium | P2 | Personalized training + task list |
| Accessibility simulator (wheelchair) | High | Medium | P2 | Needs verified dimensions |
| Fire module (smoke/visibility, evacuation) | Very high | Medium-high | P2 | Training scenario, not fluid physics |
| Flood module (water level) | Medium | High | P3 | Visual scenario only |
| Workplace safety module | Very high (B2B) | High | P3 | Factories, warehouses, labs |

**Hackathon target:** P0 complete and stable + Child Safety module running on the same scan. That single extra module is what proves "one scan, endless scenarios" live on stage. Everything else is shown as roadmap in the pitch.

---

## 4. Hackathon plan

```text
Dec 4  19:00 ─┬─ Phase 0  Kickoff, contracts, mobile + 3D spike
              ├─ Phase 1  Vertical slice on fixtures (overnight)
Dec 5  11:00 ─┼─ ★ Checkpoint #1
              ├─ Phase 2  Real AI + earthquake loop + module system
       14:30 ─┼─ ★ Mentoring (14:30–18:00)
              ├─ Phase 3  Child Safety module + polish
       20:00 ─┼─ ★ Checkpoint #2 → SCOPE LOCK
              ├─ Phase 4  Stabilize, README, deck, backup video
Dec 6  10:00 ─┼─ ★ Final Checkpoint → FEATURE FREEZE
       13:00 ─┼─ ★ SUBMISSION
       14:00 ─┴─ Pitch (5 min + 5 min Q&A)
```

### Phase 0 — Kickoff & spikes
- [ ] Case: **A2: Health & Wellbeing**. Scope: core + earthquake + (stretch) child safety.
- [ ] Repo: `app/` (Expo), `backend/`, `shared/contracts/`, `modules/`, `demo/`, `docs/`, `LICENSE`, `.env.example`.
- [ ] Freeze v1 schemas: `Room`, `Object`, `SafetyModule`, `SimulationResult`, `SafetyAnalysis`, `ComparisonResult`.
- [ ] **Mobile 3D spike:** `@react-three/fiber/native` + `expo-gl` renders a room and animates a shake on a real phone. If physics lib is unstable on device → deterministic/keyframed shake from backend-computed events.
- [ ] **Model access spike:** self-hosted Glimmer on Computer 1 (fits 8 GB VRAM? latency); SAM 3.1 / SAM 3D access, latency, quota (ADR-0002).
- [ ] Demo fixtures: `demo-room.json`, `demo-analysis.earthquake.json`, `demo-analysis.child.json`.

### Phase 1 — Vertical slice (fixtures)
- [ ] **App:** Home → Scan (camera / gallery / demo room) → Twin editor (confirm objects) → Module hub → 3D viewer → Results.
- [ ] **Backend:** `/rooms/analyze`, `/modules`, `/modules/{id}/run`, `/agent/analyze`, `/simulations/compare` — returning fixtures with `source: "demo"`.
- [ ] **Earthquake module v0:** seeded synthetic shake, events `wobble / slide / tip / fall / path_obstructed`.
- [ ] Rule-based fallback for recommendations.

### Phase 2 — Real AI + earthquake loop + module loader
- [ ] SAM 3.1 adapter → twin objects (cache the demo photo result).
- [ ] Glimmer agent with tools: `get_room_summary`, `list_modules`, `run_module`, `get_events`, `apply_intervention`, `create_recommendation_plan`.
- [ ] Interventions + before/after compare (same seed, same scene).
- [ ] Module loader: earthquake runs through the generic `SafetyModule` contract (not hard-coded).

### Phase 3 — Child Safety module + polish
- [ ] Child Safety module: profile input (child age) → `static_rules` (reachable height, sharp edges, sockets, tip-over risk, small objects) → agent recommendations → highlight in 3D.
- [ ] Hazard markers in the 3D view, recommendation cards, "mark as done".
- [ ] Source badges (`Live AI / Cached / Demo data / Rule-based`), disclaimers, privacy note on camera/upload.
- [ ] Use mentoring feedback for high-impact fixes only.

### Phase 4 — Stabilize & ship
- [ ] Full flow works offline with the demo room.
- [ ] Build installed on the demo phone + screen mirroring tested; Expo web build as a backup path.
- [ ] README: project, A2 fit, how to run, architecture, **Model Usage**, module system, limits, license.
- [ ] Pitch deck (8–15 slides, cover says **A2: Health & Wellbeing**), backup demo video.

### Phase 5 — Submit & pitch
- [ ] Feature freeze 10:00, submit before 13:00, rehearse ≥ 3 times.

---

## 5. Team ownership

| Person | Owns |
|---|---|
| **A — Backend / AI** | Core services, Glimmer agent runtime, SAM adapters, module loader, fallback, contracts |
| **B — Mobile 3D / simulation** | 3D viewer on device, simulation player, earthquake engine, hazard markers, before/after |
| **C — Product / UX / pitch** | App flow & screens, Child Safety module rules & copy, source library, deck, demo script, QA |

---

## 6. Demo script (90–120 s)

1. **Problem (10 s):** "Most earthquake injuries come from furniture, and most child injuries happen at home — but no checklist looks at *your* room."
2. **Scan (15 s):** Open the demo room on the phone; objects detected; confirm them.
3. **Earthquake (25 s):** Run the shake — bookshelf tips, blocks the door.
4. **Agent (15 s):** Glimmer explains the risk with a verified source and proposes fixes.
5. **Fix & compare (20 s):** Anchor the bookshelf → re-run same seed → exit stays clear.
6. **Same scan, new module (20 s):** Switch to **Child Safety**, enter "2 years old" → reachable socket, sharp table edge, unstable TV highlighted. *One scan, endless scenarios.*
7. **Close (10 s):** Safety report + platform roadmap.

---

## 7. Guardrails (apply to every module)

- Prevention and awareness tool — **not** a medical device, structural assessment or professional inspection.
- Unknowns (anchoring, materials, real dimensions) are shown as unknown; the user confirms the twin.
- Simulations are simplified and seeded; wording is "observed in this scenario", never "will happen".
- Agent cites only the verified source library; output is schema-validated; rule fallback on failure.
- Room photos are private: not stored by default, provider disclosed at upload, no keys in the app bundle.
- Profile data (child age, mobility needs) is user-declared and used only to adapt recommendations.

---

## 8. After the hackathon

### Product expansion (module by module)
1. **Elderly / Fall Prevention** → caregivers, home-care services, nursing homes.
2. **AI Room Optimizer** → "Optimize My Room" with budget and "don't move" constraints.
3. **Accessibility** → wheelchair path testing with verified measurements.
4. **Fire** → smoke-visibility and evacuation training.
5. **Chain reactions & AI Scenario Generator** across all modules.
6. **Flood**, then **Workplace Safety** (B2B, OHS teams).
7. Re-scan verification: confirm a visible fix was made (visible change only).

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
- Expert review of each module's rules and recommendations before public release.
