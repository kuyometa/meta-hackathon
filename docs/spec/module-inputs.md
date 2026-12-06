# Child Safety and Accessibility: models, photos and inputs

Human decision (Dec 6): the scope lock is lifted for **Child Safety** (first) and a
**minimal Accessibility** module (second, time-boxed). Both run on the **same demo-v3 twin**
as earthquake: one scan, new module. This file says what each module needs from the
models, the photos and the user. Scope and priorities stay with the leader (#20).

## Principles

- **No new model and no new paid pipeline are required.** Both modules are deterministic rule
  engines on the confirmed twin (`static_rules`, `reach_and_path`), as the spec plans.
  SAM 3.1, SAM 3D and Glimmer are reused, not extended.
- **User placement beats detection** for small or wall-mounted items (sockets, windows,
  cables). The confirm screen already has tap-to-place for the door. The same gesture places
  a socket or window, with `source: user`.
- **Every threshold is cited** from the source library. No unsourced numbers in rules, UI or
  pitch.
- **Our dimensions are model estimates.** A result inside the uncertainty margin is shown as
  "uncertain, measure to confirm", never as pass or fail.

## What demo-v3 already has

Room 4.12 × 3.01 × 2.6 m. One door (`door_01`). Objects: bookshelf (1.74 m, not anchored,
skateboard on top), bed, desk, wooden chair, armchair, office chair, rug, curtain,
skateboard. **No socket, TV, window opening, cable or small objects are in the twin.**

## Child Safety (`static_rules`, P1)

**Profile input:** the child's age (e.g. 1, 2 or 4 years). It maps to a reach height and a
climbing ability from a cited source (e.g. CPSC "Anchor It!", AAP home-safety guidance).

| Rule | Twin data it needs | Where it comes from |
|---|---|---|
| Tall furniture tip-over / climbing | height, depth, `anchored`, items on top | already in the twin (bookshelf + skateboard on top) |
| Heavy or falling item within reach | object height or `heightFromFloorM` vs reach height, mass | twin + Glimmer attribute estimates (recorded, 10/10) |
| Sharp corner within reach | edge type of tables and desks | **new attribute** `edges: sharp/rounded/unknown`: Glimmer estimate or user toggle |
| Reachable socket | socket position on a wall, height | **user tap-to-place** (or SAM 3.1 prompt `electrical outlet` on a close-up photo) |
| Window or balcony reachable by climbing | window opening + climbable furniture within ~1 m | window as an `openings[]` entry (schema already allows `window_*`), user-placed |
| Small objects or cables within reach | position below reach height | optional: user tap-to-place; not in demo-v3 |

**Optional, reusing MuJoCo (stretch only):** a "child climbs or pulls" test that applies a
horizontal force at a shelf height and checks tip-over before and after anchoring. It reuses
the engine and the before/after flow.

**Photos (only if the twin needs new items):**

1. The same room, unchanged (demo-v3). No new scan is needed for the rules above.
2. **Close-ups** (1×, good light, the object filling ~1/3 of the frame): the wall socket(s)
   with the floor visible for height, the window with its handle, the desk corner.
   They're used for the user's placement and as pitch evidence, not as a new
   reconstruction.

**Outputs:** the same `ModuleRunResult` / `SafetyAnalysis` shapes as earthquake: findings
with `severity`, hazard markers on objects or wall points, sourced recommendations
(anchor the bookshelf, remove items from the top, cover the socket, corner guard, window
lock), "mark as done", and before/after by re-running the rules after a fix.

## Accessibility (`reach_and_path`, P2, minimal)

**Who it's for:** wheelchair, walker or cane users, older adults with reduced mobility,
people with a temporary injury, and their caregivers.

**Profile input:** wheelchair width (default editable, e.g. 0.70 m) and turning diameter
(default from the cited standard).

| Check | How (deterministic) | Twin data it needs |
|---|---|---|
| Door clear width | `openings[door_01].width` vs the minimum | door width; **user-measured** is best |
| Clear path door → bed / desk | 2D occupancy grid from object footprints, inflated by half the chair width; BFS from the door; report the narrowest gap | footprints (position, size, rotation) |
| Turning space | largest free circle in the room (distance transform) vs the turning diameter | footprints |
| Seated reach | common items above or below the seated reach range | object heights |
| Trip edges | rug edges and cables on the path | rug footprint (in the twin) |

Reference values: ADA 2010 Standards (accessible route clear width, 1.5 m turning circle,
door clear opening) and TS 9111. **Verify every value against the source before use.**

**Accuracy is the risk.** Single-view depth put furniture 0.8–1.6 m off before user
corrections (demo-v3 README). Path checks need ~5 cm. So:

- **Required user input:** measure the door width and the narrowest gap on the path (two tape
  measurements) on the confirm screen; the twin keeps them as `source: user`.
- Without them, every result within ±10 cm of a threshold is "uncertain, measure to
  confirm".

**Photos (best case):**

1. A photo **from the doorway** with the floor visible along the path (0.5× wide angle if
   available).
2. A photo from the opposite corner toward the door (multi-view merge, ADR-0006, if the
   pipeline is used).
3. The door fully in frame, frame to frame.

**Outputs:** the path drawn on the floor in 3D (green, amber for uncertain, red), the
narrowest gap with its value and source, the turning circle, and recommendations
(move the desk 20 cm, remove the rug edge). Re-run after the move for before/after.

## Glimmer (optional, recorded)

If time allows after each module merges: one cached `SafetyAnalysis` per module run
(~90 s each, `reasoning_strength: minimal`), and the `edges` attribute for tables and desks.
The rule fallback stays the live path.

## Not in scope

Fire, flood, elderly and workplace stay roadmap. No medical or fall-risk scoring of a
person. No certification ("accessible home" or "child-safe home").
