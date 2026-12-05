# `demo-v3`: candidate demo room from the bed side, view D (#148)

**Candidate hand-off; `demo-v2` stays the served demo room** until the leader and the human
decide. One room view (view D, the bed side), its metric twin, three `physics_mujoco` runs
on the Strong training shake with their playback, two before/after comparisons and the
SAM 3D meshes. Laid out like `demo-v2/`.

## Source

- **Photo:** one 1× photo of the human's room from the bed side (`demo-photos-v3`, a draft
  release; not in the repo, never logged): `view-d-bed.jpg`, SHA-256 in `report.json`.
- **Paid fal.ai calls:** one live run, **17 × `fal-ai/sam-3-1/image`** (17 prompts, every
  instance) + **1 × `fal-ai/sam-3/3d-objects`** (all 10 objects in one call); about
  $0.06–0.10 at #106's rates. Every response is cached per call; this build is a cache
  replay (0 calls, $0).
- **Detection:** SAM 3.1, every instance, de-duplicated across labels, masks paired with
  their box by position (as `demo-v2`). Detected: bookshelf, **bed**, desk, wooden chair,
  armchair, chair (the office chair), rug ×2, curtain, skateboard.
- **Metric twin:** `make_metric_twin` with the backend's size priors, then the user
  corrections below (`build_demo_room.py`, all reproducible with `--replay`).
- **GLBs:** normalized into the object frame (metres, base-footprint origin), each < 2 MB.
- **Collision:** CoACD with a 180 s budget per mesh. Every mesh has convex hulls.

## User corrections (the confirm screen's actions)

The automatic scale (median of the anchor ratios) came out **1.99**, about 1.18× too large:
two anchors are cut off at the image edge (the desk, ratios 6.8 / 2.1 / 3.2; the office
chair, back only). The curtain was 2.98 m under a 2.6 m ceiling, and the bookshelf, chairs
and armchair were 1.14–1.29× their `demo-v2` sizes. Single-view depth also put the
furniture along the window wall 0.8–1.6 m in front of it.

| correction | what | why |
|---|---|---|
| `--scale view-d-bed=0.85` | whole room ×0.85 (ceiling kept) | sizes match `demo-v2`'s for the same objects (bookshelf 0.87 × 1.74 m vs 0.84 × 1.70 m; skateboard identical) |
| `--drop obj_08` | the second rug | a duplicate of `obj_07` (one rug in the photo) |
| `--label obj_06=office_chair` | `chair` → office chair | the photo; mass prior 13 kg |
| `--size obj_01=depth:0.35` | bookshelf depth | as confirmed in `demo-v2` |
| `--size obj_03=0.58 × 0.67 × 1.37` | desk | `demo-v2`'s confirmed size (only its corner is in view D) |
| `--size obj_06=0.70 × 1.00 × 0.68` | office chair | `demo-v2`'s size (only its back is in view D) |
| `--move` bed, armchair, wooden chair, bookshelf | against the window wall (the bed also against the left wall) | the photo (and `demo-v2`: the bookshelf stands beside the window) |
| `--move` desk, office chair | the desk 0.19 m in front of the bookshelf, the chair at its left side | `demo-v2`'s gap (view B sees the whole desk) |
| `--move` rug | under the chairs | the photo |
| `--place obj_10=on_top:obj_01` | skateboard on top of the bookshelf | the photo |
| `openings[door_01]` | **added**: on the wall opposite the window, 0.56 m from the right wall | not in view D; `demo-v2`'s door, placed as there |

Room: 4.12 × 3.01 × 2.6 m.

## Runs (Strong: `shake_training_strong_v1`, 0.04 m, 1.5 Hz, seed 42)

| run | interventions | result |
|---|---|---|
| `earthquake.run.strong.baseline.json` (`run_earthquake_mj_bda226e1982e`) | none | **the bookshelf tips (high, verifier agrees)** onto the desk and the office chair; the desk is pushed into the exit route and the skateboard falls from the top into it (both high). The wooden chair tips (medium). **Blocked: `door_01`** |
| `earthquake.run.strong.anchor-bookshelf.json` (`run_earthquake_mj_e8079b50524c`) | anchor `obj_01` bookshelf | the bookshelf stays up, **door clear**; the skateboard still falls, the wooden and office chairs still tip (medium) |
| `earthquake.run.strong.fixed.json` (`run_earthquake_mj_610fc2c58644`) | anchor `obj_01` bookshelf; move `obj_10` skateboard to the floor at the foot of the bed; anchor `obj_06` office chair ("lock the castors / put it away") | **door clear**; low events only, **except the wooden chair, which still tips (medium)** and bumps the office chair |

- **Verifier (rocking block):** `obj_01` bookshelf **agrees** in all three runs.
- **Comparisons** (`comparison-result`, built like `POST /modules/earthquake/compare`):
  `earthquake.compare.strong.anchor-bookshelf.json` and `earthquake.compare.strong.fixed.json`,
  each against the baseline.
- **Requests:** `earthquake.run-request.strong.*.json`, next to the runs.
- **Playback:** `<runId>.poses.json` (poses.v2).
- **Deterministic:** the same twin, meshes, scenario and interventions give the same
  `runId` (rebuilt twice).
- **No Moderate run.**

## Known limits

- **Corrected by hand:** the scale, the positions along the window wall, the desk and office
  chair sizes and the door come from the photo and `demo-v2`, not from the scan alone (see
  the table). The bookshelf only tips with `demo-v2`'s 0.19 m desk gap; with the desk 2 cm
  in front it leans on the desk and slides (verifier uncertain).
- **Masses are the backend's category priors** (no model), e.g. bookshelf 45 kg;
  `attributes.estimateSource: fallback` on every object says so.
- **Strong is sensitive:** small changes in the twin move the outcome. The runs here are
  exact for this twin and these meshes; change either and rerun them.
- **Not in view D:** the door, the air conditioner, the picture frame. Object ids skip
  `obj_08` (the removed rug).
- **`SHA256SUMS`** covers every file here byte for byte (`sha256sum -c SHA256SUMS`);
  `.gitattributes` keeps them exact on Windows checkouts (#122).
