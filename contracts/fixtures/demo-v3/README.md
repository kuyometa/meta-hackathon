# `demo-v3`: candidate demo room from the bed side, view D (#148, #152)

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
| `--rotate obj_02=180` | bed turned in place: the black headboard against the window wall | the human's check against the room (#152) |
| `--move obj_03=1.54,-0.31` | the desk 0.10 m in front of the bookshelf | #148 used `demo-v2`'s 0.19 m; with the turned bed that left the desk 3.8 cm from the door's approach zone, and anchoring the shelf no longer cleared the door. 0.10 m keeps the tip and gives 12.9 cm (#152) |
| `--rotate obj_06=90`, `--move obj_06=0.91,-0.25` | the office chair faces the desk, at its left side | the human's reference look (#151: x 1.12, slightly under the desk); the desk's collision hulls are solid under the top, so x is 0.91, the smallest shift with no contact at t = 0 (at 1.12 the hulls overlap by 20.6 cm) |
| office chair mesh | `glb/obj_06.glb` is **`demo-v2`'s `glb/obj_04.glb`** (byte-identical) | mesh from view B of the same room: view D sees only the chair's back (#152) |
| `--move` rug | under the chairs | the photo |
| `--place obj_10=on_top:obj_01` | skateboard on top of the bookshelf | the photo |
| `openings[door_01]` | **added**: on the wall opposite the window, 0.56 m from the right wall | not in view D; `demo-v2`'s door, placed as there |

Room: 4.12 × 3.01 × 2.6 m.

## Intensity levels (#153): the app's slider

Five stops, all recorded on this twin with the same meshes and fixes; `levels.json` is the
index for the frontend (files, runIds, labels). `physics_mujoco` drives each with the
request's `scenario.motion` (`synthetic_floor`, 0.75 Hz, azimuth 40°, seed 42); the
`groundMotion` next to it is the same peak for the fallback engine. Not tuned: this is what
happens.

| stop | peak floor accel. (MMI, Wald et al. 1999) | files | baseline | anchor-bookshelf | fixed |
|---|---|---|---|---|---|
| Moderate | 0.06 g (V) | `*.mmi5.*` | one chair wobbles (1 low); door clear; verifier agrees | 1 low | 1 low |
| Strong | 0.13 g (VI) | `*.mmi6.*` | one chair wobbles (1 low); door clear; verifier agrees | 1 low | 1 low |
| Very strong | 0.25 g (VII) | `*.mmi7.*` | wobbles, the skateboard slides (3 low); door clear; verifier agrees | 1 low | 1 low |
| Severe | 0.36 g (VIII) | `*.mmi8.*` | **the skateboard falls** onto the desk (medium); the bookshelf wobbles, doesn't tip (verifier *uncertain*); door clear | 2 low | 1 low |
| Violent | 0.8 g (IX) | `*.strong.*` (below) | **the bookshelf tips** (verifier agrees), door blocked | door clear | door clear (the wooden chair tips) |

The Violent stop is the Strong set: its scenario keeps the module preset's id and label
("Strong training shake", the same words as the 0.13 g stop), since relabelling would
change its runIds. Match by scenario id; the app shows "Violent".

## Runs (Strong: `shake_training_strong_v1`; `physics_mujoco` drives it at 0.8 g peak floor acceleration, 0.75 Hz, azimuth 40°, seed 42)

The scenario's `groundMotion` (0.04 m, 1.5 Hz) only drives the fallback engine
`physics_shake`; `physics_mujoco` uses the preset `motion` (0.8 g, about 0.35 m floor
displacement; checked in the poses' floor track). That is about MMI IX.

| run | interventions | result |
|---|---|---|
| `earthquake.run.strong.baseline.json` (`run_earthquake_mj_467a2d4d31fd`) | none | **the bookshelf tips (high, verifier agrees)** onto the desk; the skateboard falls from its top (medium); the desk and the office chair (which tips) end up in the exit route (both high). **Blocked: `door_01`** |
| `earthquake.run.strong.anchor-bookshelf.json` (`run_earthquake_mj_f856fa22d9ea`) | anchor `obj_01` bookshelf | the bookshelf stays up, **door clear**; the skateboard still falls, the wooden and office chairs still tip (medium) |
| `earthquake.run.strong.fixed.json` (`run_earthquake_mj_6c0c44c436d4`) | anchor `obj_01` bookshelf; move `obj_10` skateboard to the floor at the foot of the bed; anchor `obj_06` office chair ("lock the castors / put it away") | **door clear**; low events only, **except the wooden chair, which still tips (medium)** |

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
  the table). The bookshelf tips with the desk 0.10–0.19 m in front of it; with the desk
  2 cm in front it leans on the desk and slides (verifier uncertain).
- **Desk/door margin: 12.9 cm.** The desk's door-side end is at z 0.375; the door's
  approach zone starts at z 0.504. At 3.8 cm (#148) a change elsewhere in the room (the
  turned bed) let the desk slide into the zone in the anchored run, so the margin was
  raised (#152). Under Strong a re-run on another machine can still differ in details
  (#149): serve these cached runs, don't recompute them.
- **The Violent baseline's door blockage is machine-sensitive** (#156): the desk reaches the
  door's zone at 3.64 s here (Computer 1); a re-run on Computer 3 (macOS arm64) gave the
  same runId and the same tip (2.332 s, verifier agrees) but the desk stayed out of the
  zone. Say "can block the exit", not "will". Both fix runs are clear on both machines.
- **Masses are the backend's category priors** (no model), e.g. bookshelf 45 kg;
  `attributes.estimateSource: fallback` on every object says so.
- **Strong is sensitive:** small changes in the twin move the outcome. The runs here are
  exact for this twin and these meshes; change either and rerun them.
- **Not in view D:** the door, the air conditioner, the picture frame, the office chair's
  front (its mesh is from view B). Object ids skip `obj_08` (the removed rug).
- **`SHA256SUMS`** covers every file here byte for byte (`sha256sum -c SHA256SUMS`);
  `.gitattributes` keeps them exact on Windows checkouts (#122).

## Child Safety (beta, #165)

`child_safety.run.{baseline,fixed}.json` with their requests: the canonical result of the
`static_rules` engine on this twin for a 3-year-old (`profile.childAgeYears: 3`). No shake,
no playback (`keyframesUrl: null`); `events` is empty and the hazards are `findings`.

| rule | object | severity |
|---|---|---|
| `tall_furniture_unanchored` (≥ 1.2 m, not anchored) | bookshelf `obj_01` | high |
| `object_on_tall_furniture` (resting on top of furniture ≥ 1.2 m) | skateboard `obj_10` | medium |
| `climbable_near_window` (≤ 1.0 m tall, ≤ 0.5 m from the window wall) | wooden chair `obj_04`, armchair `obj_05` | medium |

The fixed run assumes the bookshelf anchored and the other three moved, and has no findings.
The window is taken from the curtain `obj_09`. Sockets, cords, edges and small objects are
not in the twin, so they are not checked (listed in `summary.limitations`).

## Accessibility (beta, #175)

`accessibility.run.{baseline,fixed}.json` with their requests: the canonical result of the
`reach_and_path` engine on this twin for a wheelchair user (`profile: {}`). No shake, no
playback, `events: []`; the hazards are `findings`. Footprints are axis-aligned rectangles
from `position`, `dimensionsM` and yaw (0, ±π/2, π).

| rule | threshold | demo-v3 |
|---|---|---|
| `door_too_narrow` | door `widthM` < 0.8 m | door 0.9 m: no finding |
| `door_approach_space` | clear depth into the room over the door's width < 1.2 m; the finding is on the nearest object | desk `obj_03` at 1.13 m: medium |
| `target_approach_blocked` | no free slot 0.76 m wide × 1.22 m deep along the open long side of the desk or the bed (the side away from the nearest wall); the finding is on the object filling the slot | desk: office chair `obj_06`, medium. Bed: free (1.0 m slot) |
| `no_turning_space` | no free 1.5 m circle on the floor | free: no finding |
| `out_of_seated_reach` | storage furniture (bookshelf, cabinet, wardrobe) taller than 1.22 m | bookshelf `obj_01`: low |

The fixed run moves the office chair and the desk away and keeps only the bookshelf's reach
finding (low). Floor coverings (the rug) and wall items (the curtain) are not obstacles.

**Routes** (`routes`, optional in `module-run-result`): the wheelchair route from the door to each target's free approach slot, 0.9 m wide, as `[x, z]` floor points. `clear`, or `blocked` with `blockedBy` and the points ending where it stops. Baseline: the bed is clear and the desk is blocked by the office chair. Fixed: both clear. The engine (#176) computes the points; the fixture carries its output.
