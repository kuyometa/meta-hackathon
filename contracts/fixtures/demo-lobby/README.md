# `demo-lobby`: an office lobby as the second room (#194)

A second recorded room next to `demo-v3` (the bedroom, unchanged). One photo of an office
lobby, its metric twin, `physics_mujoco` runs at all five slider stops (baseline, one anchor
fix, all fixes) with playback and comparisons, Child Safety and Wheelchair Accessibility
runs, and the SAM 3D meshes. Laid out like `demo-v3/`. Advice is the rule-based fallback
(no Glimmer recording).

## Source

- **Photo:** one photo of an office lobby (the human's; not in the repo, never logged). Its
  SHA-256 is in `report.json`.
- **Paid fal.ai calls:** one live run approved by the human: 20 × SAM 3.1 image, 2 × SAM 3D,
  10 × SAM 3D objects (32 calls). This hand-off is a cache replay (0 calls).
- **Detection:** SAM 3.1 with the extra prompts "phone booth, potted plant, stanchion".
- **GLBs:** normalized into the object frame (metres, base-footprint origin), each < 2 MB.

## Corrections

- **Dropped a second chair:** the orange chair's reflection in the phone booth's glass.
- **Dropped a door:** the booth's own glass door. The one door kept, `door_02`, is the beige
  door at the back.
- **Masses** (no model; stated estimates where the backend has no category prior): phone booth
  250 kg, the two tall palms 15 kg, the small plant 5 kg, stanchions 8 kg (weighted base),
  chair 6.2 kg (backend prior).
- **Palms' centre of mass** (`physics.comHeightM` 0.35 m): the weight of a potted palm is the
  pot and soil, not the leaves. With uniform density over the mesh the palms tipped over with
  no shake at all (0.005 g).
- **`obj_04` collides as its measured box:** its mesh's pot is only ~0.19 m wide and its
  centroid sits ~8 cm off it, so it fell over at rest even with the low centre of mass. The
  app still shows its mesh. Every other object uses CoACD hulls (180 s budget).

| Object | Label | W × H × D (m) | Mass (kg) | COM height (m) |
|---|---|---|---|---|
| `obj_01` | chair | 0.49 × 0.81 × 0.53 | 6.2 | — |
| `obj_03` | phone booth | 1.11 × 2.18 × 1.04 | 250.0 | — |
| `obj_04` | potted plant | 1.20 × 1.73 × 1.34 | 15.0 | 0.35 |
| `obj_05` | potted plant | 1.43 × 1.59 × 1.19 | 15.0 | 0.35 |
| `obj_06` | potted plant | 0.46 × 0.63 × 0.49 | 5.0 | — |
| `obj_07` | stanchion | 0.37 × 0.89 × 0.36 | 8.0 | — |
| `obj_08` | stanchion | 0.40 × 0.97 × 0.39 | 8.0 | — |

## Earthquake: what happens at each stop

Fixes: **anchor-booth** = anchor the phone booth (`obj_03`), the tallest and heaviest object.
**fixed** = anchor the booth, move the small plant (`obj_06`) out of the path to the door,
and move both stanchions (`obj_07`, `obj_08`) to the right wall. Low-severity events
(wobbles, small slides) are left out below; they are in the runs.

| Stop | Baseline | anchor-booth | fixed |
|---|---|---|---|
| 1 Moderate (0.06 g) | nothing<br>`run_earthquake_mj_3743515551c3` | nothing<br>`run_earthquake_mj_489343a3c961` | nothing<br>`run_earthquake_mj_bded07158414` |
| 2 Strong (0.13 g) | nothing<br>`run_earthquake_mj_861ddd369df7` | nothing<br>`run_earthquake_mj_8cba26ec7b6d` | nothing<br>`run_earthquake_mj_69a9596e9d1a` |
| 3 Very strong (0.25 g) | potted plant (obj_06) tip [medium]<br>`run_earthquake_mj_0fa078421642` | potted plant (obj_06) tip [medium]<br>`run_earthquake_mj_a6bc1fece34a` | potted plant (obj_06) tip [medium]<br>`run_earthquake_mj_521faa87d2ec` |
| 4 Severe (0.36 g) | potted plant (obj_06) collide → obj_03 [medium]; stanchion (obj_07) collide → obj_03 [medium]; potted plant (obj_06) tip [medium]; stanchion (obj_07) collide → obj_08 [medium]; stanchion (obj_07) tip [medium]<br>`run_earthquake_mj_cd0e4b3339ec` | potted plant (obj_06) tip [medium]; potted plant (obj_06) collide → obj_08 [medium]<br>`run_earthquake_mj_521c1233d82a` | potted plant (obj_06) tip [medium]<br>`run_earthquake_mj_edaa1b6d739b` |
| 5 Violent (0.8 g) | phone booth (obj_03) collide → obj_05 [medium]; potted plant (obj_06) tip [medium]; stanchion (obj_07) collide → obj_03 [medium]; potted plant (obj_06) path_obstructed → door_02 [high]; stanchion (obj_07) tip [medium]; stanchion (obj_08) tip [medium]; stanchion (obj_07) collide → obj_05 [medium]; phone booth (obj_03) tip [high]; stanchion (obj_07) collide → obj_08 [medium]; chair (obj_01) collide → obj_07 [medium]; stanchion (obj_08) collide → obj_03 [medium]; potted plant (obj_05) slide [medium]; chair (obj_01) tip [medium]; **blocks door_02**<br>`run_earthquake_mj_078877d6a9eb` | potted plant (obj_06) tip [medium]; potted plant (obj_06) path_obstructed → door_02 [high]; stanchion (obj_07) collide → obj_03 [medium]; stanchion (obj_07) tip [medium]; stanchion (obj_08) tip [medium]; potted plant (obj_06) collide → obj_08 [medium]; stanchion (obj_07) collide → obj_01 [medium]; **blocks door_02**<br>`run_earthquake_mj_6189f7dae483` | potted plant (obj_06) tip [medium]; stanchion (obj_08) tip [medium]; stanchion (obj_07) tip [medium]<br>`run_earthquake_mj_e6e73f60cb5e` |

**The story, honestly:** nothing happens at Moderate and Strong. At Very strong the small
plant tips; at Severe a stanchion tips too. At Violent the phone booth tips over and the small
plant falls into the path to the door. Anchoring the booth stops it tipping; with all fixes
the door stays clear, but the small plant and the stanchions still tip where they stand
(medium), now away from the route. The verifier agrees on the booth and both palms at every
stop, except the booth at Violent in the baseline (`uncertain`).

## Child Safety and Accessibility

- **Child Safety** (`static_rules`, child 3 years): the phone booth (2.18 m) and both palms
  (1.73 m, 1.59 m) are tall and not anchored. **fixed** anchors all three: no findings.
  `run_child_safety_f14ffb8b3847` → `run_child_safety_d9cdfb894200`.
- **Wheelchair Accessibility** (`reach_and_path`): no findings. There is nothing to fix, so
  `accessibility.run.fixed.json` is the same run as the baseline (no interventions),
  `run_accessibility_7df8c65d8b65`.

## Limits

- One photo: the room's size (4.72 × 4.16 m) and positions are model estimates.
- Masses are estimates, not measured.
- `obj_04` simulates as a box (see above).
