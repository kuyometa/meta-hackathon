# ADR-0003: Whole-room 3D via fal.ai (SAM 3 + SAM 3D Objects)

- **Status:** Proposed (final once a human approves and this PR is merged)
- **Date:** 2026-12-05
- **Deciders:** human (repo owner), decision and test run on #16 (02:44) and on #20 (06:10); recorded by the leader
- **Amends:** spec P0 #3 and #5, §6 (perception, 3D assets), §8 (SAM sections), §16 (env); ADR-0001 §4; supersedes the SAM recommendation of #16

## Context

The SAM spike (#16) found no hosted SAM 3D at Meta, and open weights that need ≥ 32 GB of VRAM.
The human tested **fal.ai** end to end on a real living-room photo (#16) and it worked:

- **Detection:** `fal-ai/sam-3/image` is called once per text prompt. It returns a normalized `[cx, cy, w, h]` box, a score and a PNG mask. 7 of 7 objects were found, with scores 0.87–0.96 and 1.5–20 s per prompt.
- **3D:** `fal-ai/sam-3/3d-objects` takes `mask_urls` (one per object). It returns per-object textured GLBs plus `translation` and `scale`, with the rotation **baked into the GLB**. 7 objects took 149 s.
- **Frame:** camera-centred, with +x = photo-left, +y = up and +z = away from the camera, in approximate meters.
- **Budgets:** the GLBs measured by the leader are 4.1k–15.7k triangles, 1024² textures and 0.84–1.69 MB each. That is within the frontend budget (≤ 20k, ≤ 1024², ≤ 2 MB).
- **Pitfalls:** several boxes in `box_prompts` collapse into one object, and the combined `model_glb` overlaps objects.

## Decision

1. **The whole room in 3D is P0**, not just one hero object. Photo → SAM 3 masks → SAM 3D
   per-object GLBs → pipeline into the twin frame → deterministic layout fix → the app
   renders every object → the seeded shake runs on them.
2. **Provider: fal.ai** (paid; human-approved, $10 credit). The model is labelled honestly
   as **SAM 3** (`object.source: "sam3"`, `modelRun.provider` names fal), not "SAM 3.1".
3. **`FAL_KEY` lives only on Computer 1** (env, never in the repo), and every fal call runs
   from there. The backend-worker (C1) adapter does this (#34).
4. **Cost rules:** the demo room is generated **once** (#35) and shipped as cached
   fixtures and bundled GLBs. Results are cached by image hash, and live 3D can be switched
   off in config. Tests always use recorded fixtures, never live calls.
5. **Async:** reconstruction is a background job (`POST /rooms/{id}/reconstruct`,
   `GET /jobs/{id}`, contract v1.1 #31). While it runs, the twin shows **one box per
   detected object**; meshes replace the boxes when they arrive.
6. **Pipeline and layout fix belong to simulation (#32, #33):**
   - Map the camera frame to the room frame (contracts/README: y-up, floor at y = 0).
   - Compute `dimensionsM` from the GLB bounds × scale.
   - **Normalize each GLB** to the object frame (base-footprint origin, +z front). This keeps
     scene.v1 (#25) unchanged; frontend asked for this on #16.
   - Snap floor objects to one floor, keep wall objects as they are, and push overlapping
     objects apart (the largest stays, 3 cm gap).
   - The user fine-tunes the result in the twin editor.
7. **Fallback:** if fal is unreachable, over budget or switched off, the scan falls back to
   the cached or demo room, with honest `source` labels (spec §9).

## Alternatives considered

- **Self-hosted SAM 3D:** needs a Linux GPU with ≥ 32 GB of VRAM. No team machine has one.
- **Meta Model API for SAM 3.1:** detection only, and no key yet. fal covers both steps with one key.
- **Hero object only** (spec v2.0): rejected by the human; the whole room is the demo's core.

## Consequences

- The demo needs **no network for 3D** (cached). A live scan in the demo is optional and
  takes about 2.5 min for 3D, so the presenter shows boxes first.
- The app bundles about 7–9 MB of GLBs for the demo room (the frontend asset budget).
- Wall objects (TV, shelf, curtain) don't sit on the floor. The physics engine treats
  objects with a base above the floor as elevated (they `fall`). Wall-mounted items should
  get `anchored` set by the user in the twin editor.
- The test photo is CC BY 2.0 and is not committed. If the demo uses it, the README gives
  the attribution.
- `.env.example`: `FAL_KEY=` replaces `MODEL_API_KEY=` / `SAM3D_API_KEY=` (#19).
