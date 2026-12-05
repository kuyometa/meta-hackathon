# Scanned demo room (#80, ADR-0005)

The **real demo room**: one photo of the human's bedroom (used with their permission; the
photo is not in the repo), reconstructed by SAM 3 + SAM 3D via fal.ai and made metric
**automatically** (ADR-0005). **No value here was measured by hand.**

| File | Schema | Source |
|---|---|---|
| `room.json` | `room-session` | #79 hand-off (`make_metric_twin`, scale 1.511 from 7 anchors); demo masses added (below) |
| `earthquake.run.shake.json` | `module-run-result` | `physics_shake`, moderate training shake, seed 42 (`../earthquake.run-request.json`), engine output |

Still to come (simulation, #96): the `anchor_assumed` compare and the `physics_mujoco` runs + `poses.v2`.

## How it was made

- **Detection + meshes:** 11 furniture prompts (08:50Z run, #35) + `door`, `window` (12:17Z
  run, #79). In total 13 SAM 3 + 2 SAM 3D requests, about $0.10 at list prices. GLBs `obj_01…09` are
  byte-identical to `../demo35/glb/` (same `SHA256SUMS`).
- **Metric scale:** s = 1.511 (median over the bookshelf, bed, desk, office chair, armchair, air
  conditioner and door vs. the backend's category priors; spread 0.23). Room 4.44 × 4.06 m; the ceiling is
  the 2.6 m prior.
- **Clamps** (outside [prior ÷ 1.5, prior × 1.5]): bookshelf depth 0.54 → 0.30, desk height
  0.44 → 0.75 and width 1.88 → 1.20, rug height, curtain depth. The bookshelf stays at its
  scanned **1.54 m** (within range).
- **Wall items:** air conditioner at 2.27 m, picture frame at 1.60 m, curtain: `mount: wall`, static.
- **Door:** `door_01`, detected by SAM 3 (score 0.87), 1.03 × 2.0 m on the +z wall.
- **Masses:** `massSource: demo`. The backend category prior × (scaled volume ÷ prior
  volume), limited to 0.25–4× (the #94 rule). `physics_shake` doesn't read masses; MuJoCo does.
- **Rotations:** 0 for floor objects (SAM 3D bakes the rotation into the GLB). Wall items face
  the room.

## Demo story (engine output)

In the moderate training shake the **bookshelf `obj_01` tips (2.71 s)** and lands in the
door's approach, so **`door_01` is path_obstructed (3.11 s)**. With `anchor_assumed` on
`obj_01`, there are no events and the exit stays clear. Reproduce with
`safetwin_sim.api.run_module("earthquake", room, request)` on `main`.

**Known limits:** sizes are estimates (about ±10–25%). The real bookshelf is taller than 1.54 m.
The confirm screen (#90) lets the user adjust it, and the door can be placed with one tap when
no door is detected.
