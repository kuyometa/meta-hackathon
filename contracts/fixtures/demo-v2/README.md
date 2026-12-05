# `demo-v2`: hand-off of the demo room, view B (#106, ADR-0006)

**Raw hand-off for the leader to build the canonical demo fixtures from.** One room view
(the reference view B), its metric twin, three `physics_mujoco` runs on the Strong
training shake with their playback, two before/after comparisons and the SAM 3D meshes.

## Source

- **Photos:** three 1× photos of the human's room (`demo-photos-v2`, a draft release; not in
  the repo, never logged). This hand-off uses **view B only** (`view-b-desk.jpg`, SHA-256 in
  `report.json`): the multi-view merge was not good enough (view A: residual 0.82 m > 0.5 m),
  so ADR-0006's fallback applies.
- **Paid fal.ai calls for all of #106:** 53 × `fal-ai/sam-3-1/image` (17 prompts × 3 photos,
  every instance; one shape check; two wardrobe retries on view C) + 5 ×
  `fal-ai/sam-3/3d-objects`. About **$0.31** in total. Every response is cached per call;
  this build is a cache replay (0 calls, $0).
- **Detection:** SAM 3.1 with every instance kept, de-duplicated across labels (box
  IoU > 0.7; a specific label beats `chair`), masks paired with their box **by position**.
- **Metric twin:** `make_metric_twin` with the backend's size priors (scale 1.05 from 6
  known objects). The door becomes `openings[door_01]`. Sizes the user confirmed carry
  `dimensionsM.source: user_confirmed`.
- **GLBs:** normalized into the object frame (metres, base-footprint origin), each < 2 MB.
- **Collision:** CoACD with a 180 s budget per mesh (`OFFLINE_BUDGET_S`). Every mesh has
  convex hulls; none fell back to a box.

## Runs (Strong: `shake_training_strong_v1`; `physics_mujoco` drives it at 0.8 g peak floor acceleration, 0.75 Hz, azimuth 40°, seed 42; the 0.04 m / 1.5 Hz `groundMotion` only drives the fallback `physics_shake`, #153)

| run | interventions | result |
|---|---|---|
| `earthquake.run.strong.baseline.json` (`run_earthquake_mj_8dfd3e5cf25a`) | none | **the bookshelf tips (high, verifier agrees)** and blocks the door; the skateboard falls from its top into the walkway too. **Blocked: `door_01`** |
| `earthquake.run.strong.anchor-bookshelf.json` (`run_earthquake_mj_38f5d7237550`) | anchor `obj_01` bookshelf | the bookshelf stays up, **door clear**; the skateboard still falls, the office and wooden chairs still tip (medium) |
| `earthquake.run.strong.fixed.json` (`run_earthquake_mj_b2ec9c1a8d7e`) | anchor `obj_01` bookshelf; move `obj_10` skateboard to the floor right of the shelf; anchor `obj_04` office chair ("lock the castors / put it away") | **door clear, only low-severity events** |

- **Comparisons** (`comparison-result`, built like `POST /modules/earthquake/compare`):
  `earthquake.compare.strong.anchor-bookshelf.json` and `earthquake.compare.strong.fixed.json`,
  each against the baseline.
- **Requests:** `earthquake.run-request.strong.*.json`, next to the runs.
- **Playback:** `<runId>.poses.json` (poses.v2, 301 frames).
- **Deterministic:** the same twin, meshes, scenario and interventions give the same
  `runId` and a byte-identical result (rebuilt twice).
- **No Moderate run:** the app shows "no recorded run" for it.

## Known limits

- **Masses are the backend's category priors** (no model; Glimmer was on hold), e.g.
  bookshelf 62 kg. Per the contract, `physics.massSource` is still `glimmer_estimate` for a
  category fallback; `attributes.estimateSource: fallback` on every object says it is one.
- **Strong is sensitive:** small changes in the twin move the outcome. The runs here are
  exact for this twin and these meshes; change either and rerun them.
- **Not detected:** the window (B: only the curtain), the bed (not in B).
- **`SHA256SUMS`** covers every file here byte for byte (`sha256sum -c SHA256SUMS`);
  `.gitattributes` keeps them exact on Windows checkouts (#122).
