# SafeTwin AI

**Scan your room, see what an earthquake would do to it, and fix it before it happens.**
SafeTwin AI is a mobile home-safety app for injury prevention, built for the Meta hackathon,
case **A2: Health & Wellbeing**:
- one photo becomes a 3D digital twin of the room;
- a physics engine shakes it, and an independent verifier checks the result;
- an AI agent explains what to fix first;
- "Try this fix" reruns the same shake with the fix assumed, so you see the difference.

> Training scenarios for prevention awareness. **Not** an earthquake prediction or a
> structural assessment.

<table>
  <tr>
    <td align="center"><img src="docs/screenshots/01-home.jpg" width="180" alt="Home screen with the mascot"><br><sub>Home</sub></td>
    <td align="center"><img src="docs/screenshots/02-scan.jpg" width="180" alt="Scan: SAM 3.1 boxes and SAM 3D steps"><br><sub>SAM 3.1 + SAM 3D</sub></td>
    <td align="center"><img src="docs/screenshots/03-modules.jpg" width="180" alt="Safety Module picker"><br><sub>Pick a check</sub></td>
    <td align="center"><img src="docs/screenshots/04-earthquake.jpg" width="180" alt="Earthquake questions and intensity slider"><br><sub>Earthquake questions</sub></td>
    <td align="center"><img src="docs/screenshots/05-shake.jpg" width="180" alt="MuJoCo shake: the bookshelf tipping"><br><sub>The shake (MuJoCo)</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/06-after-shake.jpg" width="180" alt="After the shake: the door's path is blocked"><br><sub>After: the exit blocked</sub></td>
    <td align="center"><img src="docs/screenshots/07-glimmer-ideas.jpg" width="180" alt="Glimmer's ideas, worst first"><br><sub>Glimmer's ideas</sub></td>
    <td align="center"><img src="docs/screenshots/08-child-safety.jpg" width="180" alt="Child Safety findings for a 4-year-old"><br><sub>Child Safety</sub></td>
    <td align="center"><img src="docs/screenshots/09-wheelchair-route.jpg" width="180" alt="Wheelchair route from the door"><br><sub>Wheelchair route</sub></td>
    <td></td>
  </tr>
</table>

## 1. Why this fits A2 (Health & Wellbeing)

In earthquakes, many indoor injuries come from furniture and objects that tip, fall or block
the way out, not from the building collapsing. These hazards are cheap to fix: anchor a
bookshelf, or move a heavy item lower. But people don't see them until it's too late.

SafeTwin makes the hazard visible in **your own room** and shows the effect of a fix, so
prevention becomes concrete. The same room can also be checked for a young child (Child Safety)
and for a wheelchair user (Wheelchair Accessibility).

## 2. What the app does

1. **Home:** *Use the demo room*, or *Scan a room* / *Upload a photo*. Scanning your own room
   runs SAM 3.1 and SAM 3D on the team's GPU server and takes 5 to 10 minutes. The demo room
   opens at once.
2. **Processing:** the room photo, then numbered steps:
   - **SAM 3.1** finds the objects (with their boxes on the photo);
   - **SAM 3D** builds a 3D mesh for each;
   - the room is made life-size;
   - a turning 3D preview. Tap **Looks right**.

   Sizes, masses and anchoring are **estimated automatically** (ADR-0005). No measuring.
3. **Pick a Safety Module:**
   - **Earthquake** (the big card);
   - **Child Safety** and **Wheelchair Accessibility**;
   - more modules shown as *coming soon*.
4. **Questions:**
   - **Earthquake:** the Istanbul district, the floor, and the shake intensity: Moderate,
     Strong, Very strong, Severe or Violent;
   - **Child Safety:** the child's age, 1 to 6;
   - **Wheelchair Accessibility:** none.
5. **The check:** the steps play, then the 3D result:
   - Earthquake: the room shakes; tipped, fallen and blocking objects are marked;
   - Child Safety: the risky objects are marked;
   - Wheelchair Accessibility: the wheelchair route from the door is drawn, and where it is
     blocked.
6. **Ideas:** the fixes, worst first, each tagged **HIGH**, **MEDIUM** or **LOW**, with one line
   of why and a source.
   - When the advice comes from Muse Glimmer, the screen is titled *Glimmer's ideas*.
   - Otherwise it is titled *What to fix first* and carries a *Rule-based* note.
7. **Fix and compare:** **Try this fix** and **Try all fixes** rerun the same shake, with the
   same seed and the fix assumed, and show before and after.

**The district and floor** shift the played shake by one level each, staying between Moderate
and Violent:
- soft-ground districts and high floors play a stronger shake;
- firm ground plays a weaker one.

This is the team's simplification for a training demo, not a site survey or building
assessment. Every shake shown is a real recorded physics run.

### The demo rooms

Both rooms run fully offline from bundled, recorded runs: 5 intensity stops × (no fix, one
anchor fix, all fixes), plus Child Safety and Wheelchair Accessibility.

**Bedroom** (`contracts/fixtures/demo-v3/`), a real bedroom, with Muse Glimmer's recorded
advice:

| Intensity | Peak floor acceleration | What happens |
|---|---|---|
| Moderate | 0.06 g | one chair wobbles; nothing falls |
| Strong | 0.13 g | one chair wobbles; nothing falls |
| Very strong | 0.25 g | wobbling; the skateboard slides on the shelf |
| Severe | 0.36 g | **the skateboard falls** onto the desk; the bookshelf holds (verifier: *uncertain*, at the tipping threshold) |
| Violent | 0.8 g | **the bookshelf tips** onto the desk (the verifier agrees), the desk is pushed toward the door, and the exit **can be blocked** |

With the bookshelf anchored, or with all fixes, the exit stays clear at every stop.
- **Child Safety** (a 3-year-old): 4 findings. The bookshelf can be pulled over, the
  skateboard on it can fall, and two chairs lead to the window.
- **Wheelchair Accessibility:**
  - 1.13 m in front of the door, against 1.2 m needed;
  - the office chair blocks the way to the desk;
  - the top shelf is out of seated reach.

**Office lobby** (`contracts/fixtures/demo-lobby/`), 7 objects, rule-based advice:

| Intensity | Peak floor acceleration | What happens |
|---|---|---|
| Moderate, Strong | 0.06 / 0.13 g | nothing happens |
| Very strong | 0.25 g | the small plant tips |
| Severe | 0.36 g | a stanchion also tips |
| Violent | 0.8 g | **the phone booth tips**, and the small plant **blocks the door** |

Anchoring the booth keeps it standing, and all fixes keep the door clear.
- **Child Safety:** the booth and both palms are tall and not anchored.
- **Wheelchair Accessibility:** no problems found.

The intensity names follow the Modified Mercalli scale (V to IX, Wald et al. 1999) and are
shown in words only. They are training shakes, never magnitudes and never a prediction.

## 3. How to run

**Requirements:**
- Node.js 20+ and npm;
- Python 3.10+;
- for the phone app, Expo Go, or Xcode for a standalone iOS build.

```bash
git clone https://github.com/kuyometa/meta-hackathon.git
cd meta-hackathon
```

**Mobile app (offline: no server or keys needed):**

```bash
cd frontend
npm install
npm run sync:fixtures      # copies contracts/fixtures into the app (checks SHA256SUMS)
npx expo start             # scan the QR code with Expo Go
npm test                   # Jest
# Standalone iOS Release build on a connected iPhone (macOS + Xcode):
npx expo run:ios --configuration Release --device
```

The app runs fully on bundled fixtures by default (`EXPO_PUBLIC_API_MODE=mock`). Tap **Use the
demo room**.

**Backend (optional, for scanning your own room):**

```bash
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.lock
cp ../.env.example .env    # fill in FAL_KEY etc. locally; never commit .env
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Then start the app with `EXPO_PUBLIC_API_MODE=http` and
`EXPO_PUBLIC_API_BASE_URL=http://<backend-ip>:8000`, with the phone and the backend on the same
Wi-Fi or hotspot. See [`backend/README.md`](backend/README.md) for running Muse Glimmer locally.

**Simulation library (tests, rebuilding fixtures):**

```bash
cd simulation
python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.lock
.venv/bin/pytest -q
```

See [`simulation/README.md`](simulation/README.md).

## 4. Architecture

```
 phone (Expo + React Native)            backend (FastAPI)                         simulation (Python library)
 ─────────────────────────────          ───────────────────────────────           ───────────────────────────
 screens, SafeTwinApi (mock | http) ──► /api/v1: rooms, reconstruct, assets ──►   SAM 3.1 / SAM 3D post-processing
 three.js room in a WebView             modules, runs, agent                      metric scale + layout (ADR-0005)
 (pose playback, GLB meshes, routes)    adapters: fal.ai, Muse Glimmer            physics prep (CoACD hulls, MJCF)
 bundled fixtures for offline use       rule fallback, run cache                  physics_mujoco · physics_shake
                                                                                  rocking-block verifier
                                                                                  static_rules · reach_and_path
                          contracts/: JSON Schemas, OpenAPI v1, fixtures (the shared source of truth)
```

| Folder | What it is |
|---|---|
| `frontend/` | Expo + React Native + TypeScript app. The 3D room is a bundled three.js page in `react-native-webview`. |
| `backend/` | Python + FastAPI, API v1. Model adapters with labelled fallbacks, the Glimmer agent runtime, the module loader and the session store. |
| `simulation/` | Python library, no HTTP and no keys. The SAM pipelines, physics prep, MuJoCo engine, verifier and Safety Module definitions. |
| `contracts/` | JSON Schemas, OpenAPI v1 and the canonical fixtures every part is tested against. |
| `docs/` | Spec, ADRs, agent protocol. |

The decisions are recorded in [`docs/adr/`](docs/adr/):
- 0001: stack and module ownership;
- 0002: self-hosted Glimmer;
- 0003: whole-room 3D via fal.ai;
- 0004: MuJoCo, the verifier and the WebView viewer;
- 0005: automatic metric scale;
- 0006: SAM 3.1 detection over several photos.

### Safety Modules

A Safety Module is a folder in `simulation/modules/<id>/` with a `module.json`
(`contracts/schemas/safety-module.schema.json`) and an engine. Every run returns the same
`ModuleRunResult` shape (events, findings, verification, playback, routes), so the app, the
agent and "fix and compare" work for any module.

| Module | Engine | What it checks |
|---|---|---|
| **Earthquake** | `physics_mujoco` (fallback `physics_shake`) | five training shakes; what tips, falls, slides or blocks the exit |
| **Child Safety** | `static_rules` | tall unanchored furniture (≥ 1.2 m), objects on top of it, climbable furniture near a window |
| **Wheelchair Accessibility** | `reach_and_path` | door width, clear space at the door, approach space at furniture, a 1.5 m turning circle, seated reach. The route search is A* on a 5 cm grid with 0.45 m clearance. |

- **Engines:**
  - `physics_mujoco` is rigid-body physics on the scanned meshes, with collisions;
  - `physics_shake` is a simplified, labelled fallback;
  - runs are seeded and deterministic.
- **Verifier:** an analytic rocking-block check (Housner) with ±20% mass sensitivity.
  - It can only **lower** confidence, and the agent never upgrades it.
  - The app shows *✓ Verified* only where the check agreed.

## 5. Model Usage

| Model | Used for | How | Status |
|---|---|---|---|
| **SAM 3.1 / SAM 3** (Meta, via fal.ai `fal-ai/sam-3/image`) | finding and masking every object in the photo (furniture, door, window), each with a confidence score | one call per prompt, from the backend only (`FAL_KEY`), cached by image hash + prompt | ✅ ran on the real room photos: the bedroom and the office lobby |
| **SAM 3D Objects** (Meta, via fal.ai `fal-ai/sam-3/3d-objects`) | one textured 3D mesh per object, placed in a consistent room layout | one batched call; meshes normalized to ≤ 20k triangles / ≤ 2 MB; scaled to metres (ADR-0005) | ✅ 9 meshes in the bedroom, 7 in the lobby |
| **Muse Glimmer** (Meta, self-hosted with `llama-server` on the team's GPU) | object attribute estimates and the safety agent: prioritized fixes as a structured `SafetyAnalysis`, using tool calls (room summary, module run, sources) | local OpenAI-compatible API with JSON-schema-constrained output. Every answer is checked against its run by guardrails. | ✅ running locally; about 4 tokens/s, too slow for live use, so the answers are **recorded and replayed** |
| **MuJoCo** (physics engine, not an ML model) | shaking the twin | seeded synthetic floor motion, CoACD collision hulls | ✅ all demo runs |

**Glimmer recording status:**
- **Recorded:** six bedroom analyses, replayed with `modelRun.status: cached`: the Moderate,
  Very strong, Severe and Violent shakes, and both Violent fix runs.
- **Rejected:** three Strong attempts, by the guardrails, because they claimed events that did
  not happen.
- **Rule-based:** every other run (the Strong stop, the office lobby, Child Safety, Wheelchair
  Accessibility) uses labelled rule-based advice. It cites AFAD (earthquake), CPSC *Anchor It!*
  (child safety) and the U.S. Access Board ADA Standards (accessibility).

**Honest labels:**
- Every model output in the data carries its source: `live | cached | demo | fallback` and
  `muse_glimmer | rule_fallback`.
- The app shows a *Muse Glimmer* credit only on Glimmer's advice, and a *Rule-based* note
  everywhere else.
- **The app works with every model unreachable:** rule-based advice, category priors and
  bundled fixtures.

**Cost:** each room took a few dozen fal.ai requests or fewer (about $0.10–0.30 at list
prices). Rebuilding with corrections replays cached results at $0. Tests use fixtures and never
call fal.ai.

## 6. Privacy

- **The demo bedroom photo:** a resized copy, with its metadata removed, is published with its
  owner's consent.
- **No other personal photo is in the repo:** not the original room photos, and not the office
  lobby photo.
- **A user's own photo** is used for analysis only:
  - it is held in backend memory for the session and sent only to fal.ai for SAM;
  - it is never written to disk or logs, and not stored by default;
  - results are cached by image hash, not by the photo.
- No accounts, no analytics. API keys live only in `backend/.env` on the backend machine.

## 7. Known limitations

- **Sizes are estimates** from typical object sizes (ADR-0005), off by about ±10–25%. The user
  can adjust any value.
- **The demo rooms were corrected by hand** where one photo can't tell:
  - the bedroom is scaled ×0.85, the bed and the office chair are turned, and the desk is moved;
  - false detections were removed from the lobby (a reflection, the booth's own glass door).
  
  Each room's README in `contracts/fixtures/` lists every correction.
- **Training shakes, not real earthquakes:**
  - synthetic floor motion from 0.06 to 0.8 g;
  - the district and floor adjustment is a simplification, not a site or building assessment.
- **Strong shakes are chaotic:** the main hazard (the bookshelf tipping) is stable, but exactly
  where the desk ends up can differ between computers. The app always replays the reviewed
  recording; the exit *can* be blocked.
- **Masses and anchoring are assumptions** unless the user confirms them. The verifier's ±20%
  mass check shows where the outcome depends on them.
- **Rigid bodies:** contents (books, drawers) don't spill; soft items are approximations.
- **One photo:** objects hidden from the camera aren't in the twin.
- **Child Safety and Wheelchair Accessibility are rule checks** with common guidance thresholds,
  not a code or standards audit.
  - Sockets, cords, sharp edges, door swing and knee space are not in the room data, so they
    aren't checked.
  - The Child Safety rules do not yet depend on the child's age.

## 8. Team

Built by **Ufuk Çağdaş Köse**, **Utku Yiğit Köse** and **Ömer Faruk Ersoy** (Team Kuyo).

The work was split across four coordinated Claude Code sessions: leader, frontend, backend and
simulation. They worked only through GitHub issues and reviewed pull requests. See
[`docs/agent-protocol.md`](docs/agent-protocol.md) and [`docs/onboarding.md`](docs/onboarding.md).

| Role | Module |
|---|---|
| Leader: planning, contracts, ADRs, reviews (Ufuk's computer) | `contracts/`, `docs/` |
| Frontend (Ufuk's computer) | `frontend/` |
| Backend, the Glimmer host and the fal.ai calls (Ömer's computer) | `backend/` |
| Simulation (Yiğit's computer) | `simulation/` |

## 9. License

[MIT](LICENSE).
- Model weights and the original room photos are not part of this repository.
- Only the resized, metadata-free bedroom copy is included, with its owner's consent.
