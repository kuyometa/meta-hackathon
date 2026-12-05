# `demo-v2`: hand-off of the demo room, view B (#106, ADR-0006)

**Raw hand-off for the leader to build the canonical demo fixtures from.** One room view
(the reference view B), metric twin, two `physics_mujoco` runs on the Strong training
shake (baseline and three fixes), their playback and the SAM 3D meshes.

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
  known objects). Standard furniture clamps height only. The door becomes `openings[door_01]`.
- **GLBs:** normalized into the object frame (metres, base-footprint origin), each < 2 MB.
- **Collision:** CoACD with a 180 s budget per mesh (the 20 s default is too short on
  Computer 1). All 10 meshes have convex hulls (1–8 each), none fell back to a box.

## Manual corrections (as on the confirm screen; ADR-0005 §7)

Listed in `report.json` → `manualCorrections`; each object's `dimensionsM.source` is
`user_confirmed`.

| object | correction | why |
|---|---|---|
| `obj_02` desk | yaw +90° (before the layout fix) | it runs from the shelf toward the door in the photo; SAM 3D's per-object rotation does not hold it |
| `obj_07` air conditioner | onto the back wall (`-z`), centred above `obj_01`, at its scanned height (2.24 m), `mount: wall` | the nearest-wall rule put it on the right wall |
| `obj_10` skateboard | on top of `obj_01` (y = 1.70 m), long side along the shelf, `supportedBy: obj_01`, free body | it lies on the bookshelf in the photo |

## Runs (Strong: `shake_training_strong_v1`, 0.04 m, 1.5 Hz, seed 42)

| run | interventions | result |
|---|---|---|
| `earthquake.run.strong.baseline.json` | none | the skateboard falls from the shelf into the walkway → **`path_obstructed` door_01 (high)**; the bookshelf slides; the office chair and wooden chair tip. Blocked: `door_01` |
| `earthquake.run.strong.fixed.json` | anchor `obj_01` bookshelf; move `obj_10` skateboard to the floor right of the shelf; anchor `obj_04` office chair ("lock the castors / put it away") | **door clear**, only low-severity events; the bookshelf verifier agrees |

The requests are next to the runs (`earthquake.run-request.strong.*.json`). Playback:
`<runId>.poses.json` (poses.v2, 301 frames). The runs are deterministic (same twin,
meshes, scenario and interventions → same `runId` and result).

## Known limits

- **Masses are the backend's category priors** (no model; Glimmer was on hold), e.g.
  bookshelf 62 kg. Per the contract, `physics.massSource` is still `glimmer_estimate` for a
  category fallback; `attributes.estimateSource: fallback` on every object says it is one.
- **Strong is chaotic at the edge:** small changes move the outcome. With only the shelf
  anchored, the falling skateboard still blocks the door. With the skateboard also moved,
  the rolling office chair tips into the walkway. All three fixes are needed.
- **Not detected:** the window (B: only the curtain), the bed (not in B).
- **`SHA256SUMS` covers the files byte for byte with LF line endings.** On a Windows
  checkout with `core.autocrlf=true`, the JSON files get CRLF and the check fails (the
  same happens to `demo35`). Check out with `git -c core.autocrlf=false`, or add
  `contracts/fixtures/** -text` to `.gitattributes`.
