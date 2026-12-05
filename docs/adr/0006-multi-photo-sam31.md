# ADR-0006: Demo room from 3 photos, SAM 3.1 detection, multi-view merge

- **Status:** Accepted (human decision in the leader session, 2026-12-05 16:20 local)
- **Amends:** ADR-0003 (single photo, SAM 3 detection), ADR-0005 (scale per photo)

## Context

The one-photo demo room "looks nothing like my room" (human, iPhone run). The causes:
- an **ultra-wide (0.5×) photo**, which SAM 3D reads with depth compressed;
- our own **front/back flip** of the meshes (#103);
- the wall snapping and room box (#103);
- **missing objects** (3 wooden chairs).

The human took **3 photos at 1×** and asked to use **SAM 3.1**.

## Decision

1. **Detection: SAM 3.1** on fal (`fal-ai/sam-3-1/image`, same `FAL_KEY`), labelled
   `source: sam31`, with SAM 3 kept as a fallback. **Every instance** above the threshold is kept.
2. **Per photo:** SAM 3D (one batched call), then `make_metric_twin` (ADR-0005), which gives one twin per view.
3. **Merge (#105):** the views are registered on the floor plane against a reference view through the
   objects they share (least-squares yaw + translation over the matched centres). Duplicates are merged, the
   room box and walls are recomputed, and the residual is reported. A residual > 0.5 m fails loudly.
4. **The demo room is built offline** on Computer 1 (#106) and cached, as before. The app's
   upload API stays **one photo** for the hackathon. Multi-photo upload is P1.
5. **Photos never enter the repo or logs.** The human sends them directly to Computer 1.

## Consequences

- Cost about $0.35 (3 photos), within the $10 budget.
- Order: #103 (orientation) → #105 (merge) and #106 (SAM 3.1 + per-view twins) → the leader's
  canonical fixtures (`contracts/fixtures/demo-v2/`) → the app's default demo room → Glimmer window 4.
- **If the merge isn't good by Checkpoint #2 (20:00 local),** the demo uses the single best photo
  (B, the desk view: bookshelf, desk, door, AC) through the same pipeline, which needs no merge.
