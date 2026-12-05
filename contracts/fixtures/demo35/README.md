# `demo35`: raw hand-off of the real demo room (#35)

**Raw data, not the canonical demo room.** The canonical fixtures (`../demo-room.json` and
the run fixtures) are rebuilt from this scan with automatic metric scale (ADR-0005) in #80.

## Source

- **One paid fal.ai run** on Computer 1, 2026-12-05 08:49–08:53Z (#35): 11 × `fal-ai/sam-3/image`
  (prompts `bookshelf, bed, desk, office chair, chair, armchair, rug, air conditioner,
  picture frame, curtain, skateboard`) + 1 × `fal-ai/sam-3/3d-objects` (9 masks). SAM 3D
  request id `01a24565-b5cf-7172-b8dd-6d9585567e70`. The result was finished offline from fal's
  stored responses after the parsing fix in #74 (no second paid run).
- **Photo:** the human's own bedroom, used with their permission (demo, README and deck).
  The photo itself is **not** in the repo. The copy used has SHA-256
  `dcd72b4e77aad13556a789bbb05c224510ac9df30afdceac65080308b276e812` (1600 × 900).
- **GLBs:** normalized into the object frame (metres, base-footprint origin, +z front;
  #39), each ≤ 2 MB, ≤ 20k triangles, ≤ 1024² texture. `SHA256SUMS` covers every file here
  (`shasum -a 256 -c SHA256SUMS`).

| File | What |
|---|---|
| `room-session.json` | Twin as reconstructed (9 objects, `source: sam3`, `asset.kind: sam3d`) |
| `earthquake.run.json` | `physics_shake`, moderate preset, seed 42, on that twin |
| `report.json` | Per-object sizes, triangles, textures; the run's event counts |
| `glb/obj_01…09.glb` | SAM 3D meshes; the ids stay stable in #80 |

## Known limits (fixed by ADR-0005: #78, #79, #80)

- **Sizes are not metric:** SAM 3D's scale (the bookshelf is 1.02 m tall here). Automatic scale s ≈ 1.51.
- **No openings:** `door` / `window` were not prompted.
- **Wall items at y = 0:** the air conditioner and picture frame were treated as floor items.
- **All rotations are 0:** the rotation is baked into the GLBs.
- **Layout warning:** `obj_01` bookshelf / `obj_07` air conditioner overlap (~2 cm).
- **Detection:** no `skateboard` mask; `chair` was dropped (its box equals the covered `armchair`).
- **The run** therefore shows only a picture-frame `tip`, a curtain `fall` and a bookshelf
  `wobble`, with no `path_obstructed`. Don't use it for the demo story.
