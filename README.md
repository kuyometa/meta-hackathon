# SafeTwin AI

**Scan your room, see what an earthquake would do to it, and fix it before it happens.**
A mobile home-safety app for injury prevention (Meta hackathon, case **A2: Health & Wellbeing**).
One photo becomes a 3D digital twin of the room. A physics engine shakes it, an independent
verifier checks the result, and an AI agent explains what to fix first. "Fix and compare"
reruns the same shake with the fix assumed.

> Training scenarios for prevention awareness. **Not** an earthquake prediction or a
> structural assessment.

## 1. Why this fits A2 (Health & Wellbeing)

In earthquakes, many injuries indoors come from furniture and objects that tip, fall or
block the way out, not from the building collapsing. These hazards are cheap to fix
(anchor a bookshelf, move a heavy item lower), but people don't see them until it's too late.
SafeTwin makes the hazard visible in **your own room** and shows the effect of a fix, so
prevention becomes concrete.

## 2. Demo flow

1. **Scan:** a photo of the room. The app ships a real bedroom photo, published with its
   owner's consent (a resized copy, max 1280 px, metadata stripped), and a second recorded
   room, an office lobby, shown without its photo.
2. **Confirm objects:** sizes, masses and anchoring are **estimated automatically**
   (ADR-0005). The user taps **Looks right**, or adjusts. No measuring.
3. **Pick a Safety Module:** Earthquake, Child Safety or Accessibility (beta); more are
   shown as *coming soon*.
4. **Earthquake:** answer a few questions (Istanbul district, floor), pick a training shake
   (Moderate / Strong / Very strong / Severe / Violent) and watch the 3D room shake.
5. **Results:** what tipped, fell or blocked the door, each with a verification badge.
6. **Recommendations:** the agent's prioritized fixes, with why, uncertainty and sources.
7. **Fix and compare:** "Try this fix" reruns the same shake with the fix assumed.

**Two recorded rooms** run fully offline: the **bedroom** (`contracts/fixtures/demo-v3/`, with
Muse Glimmer's recorded advice) and the **office lobby** (`contracts/fixtures/demo-lobby/`, 7
objects, rule-based advice). Both have MuJoCo runs at all five shake levels, plus Child Safety
and Accessibility runs.

The scanned demo room's result (engine output, `contracts/fixtures/scanned-room/`): in the
moderate shake the **bookshelf tips** (the verifier agrees). In MuJoCo it **pushes the desk
into the door's path**, and the exit is blocked. With the bookshelf anchored, the exit stays clear.

## 3. How to run

| Part | Where | Commands |
|---|---|---|
| Mobile app (Expo, iOS/Android) | `frontend/` | `npm install` · `npx expo start` (Expo Go) · `npm test` |
| API (FastAPI) | `backend/` | see [`backend/README.md`](backend/README.md); `uvicorn app.main:app --host 0.0.0.0 --port 8000` |
| Simulation library | `simulation/` | `python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.lock && .venv/bin/pytest -q` |

- **Offline demo:** the app runs fully on bundled fixtures (`EXPO_PUBLIC_API_MODE=mock`, the
  default).
- **Live backend:** set `EXPO_PUBLIC_API_MODE=http` and `EXPO_PUBLIC_API_BASE_URL=http://<backend-ip>:8000`
  (phone and backend on the same Wi-Fi or hotspot).
- Copy [`.env.example`](.env.example) to `backend/.env` and fill in the values locally. Never commit it.

## 4. Architecture

```
 phone (Expo + React Native)            backend (FastAPI, Computer 1)           simulation (Python library)
 ─────────────────────────────          ───────────────────────────────         ───────────────────────────
 screens, SafeTwinApi (mock|http) ──►  /api/v1: rooms, reconstruct, assets ──► SAM 3 / SAM 3D post-processing
 three.js room in a WebView            modules, runs, agent                     metric scale + layout (ADR-0005)
 (poses.v2 playback, GLB meshes)       adapters: fal.ai, Muse Glimmer           physics prep (CoACD hulls, MJCF)
                                       rule fallback, run cache                 physics_mujoco · physics_shake
                                                                                rocking-block verifier
                          contracts/: JSON Schemas, OpenAPI v1, fixtures (the shared source of truth)
```

The decisions are recorded in [`docs/adr/`](docs/adr/): stack and ownership (0001), self-hosted
Glimmer (0002), whole-room 3D via fal.ai (0003), MuJoCo + verifier + WebView viewer (0004),
automatic metric scale (0005).

## 5. Safety Module system

A Safety Module is a folder in `simulation/modules/<id>/` with a `module.json`
(`contracts/schemas/safety-module.schema.json`) and an engine. Three are available:
**Earthquake** (physics), **Child Safety** (`static_rules`: tall unanchored furniture, objects on
top of it, climbable things near a window, for a child's age) and **Accessibility** (beta,
`reach_and_path`: door approach space, desk approach and seated reach for a wheelchair user).
Other modules appear as *coming soon*. Every run returns the same `ModuleRunResult` shape
(events, findings, verification, playback), so the app, the agent and "fix and compare" work
for any module.

- **Engines:** `physics_mujoco` (rigid-body physics on the scanned meshes, collisions) and
  `physics_shake`, a simplified, labelled fallback. Runs are seeded and deterministic.
- **Verifier:** an analytic rocking-block check (Housner) with ±20% mass sensitivity. It can
  only **lower** confidence (*Verified / Uncertain / Not checked*), and the agent never upgrades it.

## 6. Model Usage

| Model | Used for | How | Status |
|---|---|---|---|
| **SAM 3** (fal.ai `fal-ai/sam-3/image`) | object detection + masks from the photo (furniture, door, window) | one call per prompt, cached by image hash + prompt | ✅ ran on the real demo photo (13 requests) |
| **SAM 3D Objects** (fal.ai `fal-ai/sam-3/3d-objects`) | one textured mesh per object, with a consistent room layout | one batched call, meshes normalized to ≤ 20k triangles / ≤ 2 MB | ✅ 9 meshes for the demo room (2 requests) |
| **Muse Glimmer** (self-hosted, llama-server on an 8 GB GPU) | object attribute estimates and the safety agent (structured `SafetyAnalysis`) | local OpenAI-compatible API, JSON-schema-constrained output, **recorded in windows and replayed** (`modelRun.status: cached`) | ⚠️ reachable and answering (#13); ~4 tok/s is too slow for live use. Recording status: see below |

- **Honest labels everywhere:** every model output carries `source` (`live | cached | demo |
  fallback`, `muse_glimmer | rule_fallback`), and the app shows it as a badge.
- **The P0 flow works with every model unreachable:** rule-based recommendations, category
  priors and bundled fixtures, all labelled as such.
- **Glimmer recording status:** six analyses of the bedroom are recorded from the local
  server and replayed (`modelRun.status: cached`): the Moderate, Very strong, Severe and
  Violent baselines, and Violent's two fixes. Every other run (the Strong stop, the office
  lobby, Child Safety, Accessibility) uses the labelled rule-based advice.
- **Cost:** the whole demo room took 15 fal.ai requests (about $0.10 at list prices). Tests use fixtures and never call fal.

## 7. Privacy

- The photo is held in backend memory only for the session, never written to disk or logs, and
  sent only to fal.ai for SAM 3 / SAM 3D. Results are cached by image hash (not the photo).
- The bedroom photo in the app is published with its owner's consent (resized, EXIF/GPS
  stripped). A user's own photo may be shown back on their phone while it is processed; it
  is still used for analysis only and not stored by default.
  No other personal photos are in the repo.
- No accounts, no analytics. API keys live only in `backend/.env` on the backend machine.

## 8. Known limitations

- **Sizes are estimates** from typical object sizes (ADR-0005), off by about ±10–25%. For
  example, the demo bookshelf comes out 1.54 m. The user can adjust any value.
- **Training shakes, not real earthquakes:** synthetic floor motion from about 0.06 g
  (Moderate) to 0.8 g (Violent). The district and floor questions give general guidance, not a
  site or building assessment.
- **Masses and anchoring are assumptions** unless the user confirms them. The verifier's ±20%
  mass check shows where the outcome depends on them.
- **Rigid bodies:** contents (books, drawers) don't spill; soft items are approximations.
- **One photo:** objects hidden from the camera aren't in the twin.

## 9. Team

Built by **Ufuk Çağdaş Köse**, **Utku Yiğit Köse** and **Ömer Faruk Ersoy**, with four coordinated Claude Code sessions (leader, frontend,
backend, simulation) that work only through GitHub issues and reviewed pull requests. See
[`docs/agent-protocol.md`](docs/agent-protocol.md) and [`docs/onboarding.md`](docs/onboarding.md).

| Role | Module |
|---|---|
| Leader: planning, contracts, ADRs, reviews (Ufuk's computer) | `contracts/`, `docs/` |
| Frontend (Ufuk's computer) | `frontend/` |
| Backend + Glimmer host + fal.ai calls (Ömer's computer) | `backend/` |
| Simulation (Yiğit's computer) | `simulation/` |

## 10. License

[MIT](LICENSE). Model weights and the original room photos are not part of this repository; only the
resized, metadata-free bedroom copy is, with its owner's consent.
