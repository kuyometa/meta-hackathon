# ADR-0005: Automatic metric scale, wall mounting, orientation and openings from the scan

- **Status:** Accepted (human decision in the leader session, 2026-12-05: "nobody who uses this app is going to measure stuff; it must be automatic")
- **Date:** 2026-12-05
- **Amends:** spec §10 "Known limits" ("real dimensions come only from user confirmation") and the confirm-objects step (spec §5, #59)
- **Keeps:** ADR-0003 (SAM 3 + SAM 3D via fal.ai), ADR-0004 (MuJoCo, verifier, WebView viewer)

## Context

The one fal run on the real demo room (#35, #77) returned a valid twin, but not a usable one:

- **Sizes aren't metric.** SAM 3D's layout is roughly consistent across objects only up to one unknown scale. The bookshelf came out 1.02 m tall and the bed 1.33 m long.
- **No openings.** SAM 3 wasn't asked for doors, so there is no exit to block.
- **Wall items on the floor.** The air conditioner and picture frame sit at y = 0 as free bodies, so they "fall".
- **No orientation.** Every rotation is 0, although SAM 3D returns one.

Asking users to measure their room was rejected by the human: the app must work from the photo alone.

## Decision

1. **Global metric scale from known object sizes.** Every room contains objects with standard sizes. For each **anchor** object (rigid, standard furniture: bed, desk, chairs, armchair, sofa, bookshelf, wardrobe, door, air conditioner), compare its sorted SAM 3D bounding-box axes with the category prior (the #56 table). One scale factor `s` = the **median** of those ratios scales the whole layout: positions, sizes and room. On the demo room this gives s ≈ 1.52, with the bed at 2.03 m long, the office chair at 0.99 m tall and the AC at 0.86 m wide, all within ~10% of typical. Fewer than 2 anchors → no scale, with a warning and the prior sizes.
2. **Per-object plausibility clamp.** After scaling, an axis that is more than 1.5× off its category prior is pulled to the bound and flagged (e.g. SAM 3D's flat desk: 0.45 m → 0.75 m tall). Sizes keep `source: model_estimate` with a confidence that reflects the spread of the anchor ratios.
3. **Room box.** The floor extent comes from the scaled object footprint plus a margin, at least the prior room. The **ceiling height is a prior (2.6 m)**, not the object spread.
4. **Wall-mounted items** (air conditioner, picture frame, curtain, mirror, wall TV, wall shelf) keep SAM 3D's scaled height, are `mobility: static` and attached to the nearest wall, and are not free bodies in the engine.
5. **Orientation:** the yaw from SAM 3D's rotation goes into `transform.rotation`; the front comes from the nearest wall (an object's back faces the wall).
6. **Openings:** `door` and `window` join the default SAM 3 prompts. A door detection becomes an `openings[]` entry (position on the nearest wall, width from the scaled mask box), not an object. If no door is found, the confirm screen offers **one tap on the photo to mark the door**: no measuring.
7. **The user still sees and can adjust** the estimates (#59), but **accepting them is enough**. The UI labels sizes as estimates, and spec §12's wording ("observed in this scenario") is unchanged.
8. **Cost:** one extra SAM 3 call per new prompt plus one SAM 3D call on the cached photo (≈ $0.05). That is within the $10 budget, and it is still one cached demo room.

## Alternatives considered

- **Ask the user to measure:** rejected by the human.
- **A metric monocular depth model** (e.g. a hosted metric-depth endpoint): it would refine the scale from the image itself, but it is a new model and provider call (protocol §13). Kept as a post-hackathon option; the anchor-median scale needs no new dependency.
- **Phone AR / LiDAR scale:** not available through Expo Go and not on every phone.

## Consequences

- Simulation extends the perception pipeline and the layout fix; the backend passes the category priors and the new prompts and re-runs #35 on the cached photo; the leader builds the canonical demo room from that output (issues linked from this ADR's PR).
- The limit in spec §10 becomes: "sizes are estimated from typical object sizes and may be off by ~10–25%; the user can adjust them". The verifier's ±20% mass sensitivity already covers part of this, and a size sensitivity is a possible P1.
