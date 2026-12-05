# ADR-0002: Self-hosted Muse Glimmer and demo deployment on Computer 1

- **Status:** Proposed (final once a human approves and this PR is merged)
- **Date:** 2026-12-05
- **Deciders:** human (repo owner), decision posted on #13; recorded by the leader
- **Amends:** [ADR-0001](0001-stack-and-module-ownership.md) §4 (model usage) and spec §6 (deployment row)

## Context

Spec §6 assumed a hosted backend and hosted model APIs reached with keys. The SAM spike
(#16) found that the Meta Model API docs list **Muse Glimmer as open-weight / self-hosted
(Apache 2.0), not served through the Model API**. The human decided on #13 to self-host
Glimmer instead of looking for a hosted endpoint.

Available hardware, Computer 1 (leader + frontend machine): NVIDIA RTX 4070 Laptop GPU
(**8 GB VRAM**), 32 GB RAM, Intel i7-14700HX, Windows 11, ~150 GB free disk. Computers 2
and 3 have no usable NVIDIA GPU (Computer 3 is an Apple M2 with 8 GB, per #16).

## Decision

1. **Muse Glimmer runs locally on Computer 1** from its open weights, behind a local
   inference server with an HTTP endpoint (OpenAI-compatible preferred). No
   `GLIMMER_API_KEY` exists. The backend reads **`GLIMMER_BASE_URL`** (and, if needed,
   `GLIMMER_MODEL`) from config.
2. **Demo deployment: everything runs on Computer 1.** That covers the FastAPI backend and the Glimmer
   server. The demo phone runs the Expo app and reaches the backend over the **same Wi-Fi
   or a phone hotspot** (`EXPO_PUBLIC_API_URL=http://<computer-1-LAN-IP>:8000`). There is
   no cloud-hosted backend. The bundled demo room stays the offline backup (spec §9 level 5).
3. **The rule-based fallback is the default.** `/agent/analyze` and `/agent/ask` return
   `source: "rule_fallback"` whenever the Glimmer server is not configured, not reachable,
   times out, or returns output that fails schema validation after one repair attempt
   (spec §8 guardrails). Glimmer output is labelled `muse_glimmer` only when it is live
   and valid.
4. **Who builds what:**
   - **Computer 1, backend-worker session (new):** GPU-bound work. This means the local
     Glimmer spike (#13), then the Glimmer adapter and agent runtime against the local server.
   - **Computer 2, backend-worker (Ufuk):** GPU-free backend work. This means the scaffold
     (#14) and the fixture-backed API (#15), developed against fixtures and the rule fallback.
   - Both sessions own `backend/` and take only different issues, so no two open issues
     share a file. Each signs comments as `backend-worker (C1)` or `backend-worker (C2)`.
5. **Approvals still required.** The spike (#13) names a checkpoint that fits 8 GB VRAM
   (quantized if needed) with licence, source and size, and a Windows-compatible serving
   tool. The human approves both on #13 before anything is installed or downloaded.
   **Weights are never committed** (root `.gitignore` blocks common weight formats).
6. **SAM 3.1 / SAM 3D are unchanged by this ADR.** They stay fixture-only, upgrading to
   cached if a Meta Model API key (`MODEL_API_KEY`) is provided, per #16. That decision is
   pending with the human.

## Alternatives considered

- **Hosted Glimmer API**: not available per the Model API docs (#16).
- **Cloud GPU for Glimmer**: a paid service needing a human decision, and it adds a
  network dependency on stage. Rejected for the hackathon.
- **No Glimmer, rule fallback only**: still the fallback. Rejected as the only path,
  because model depth is a jury criterion (spec §2).

## Consequences

- Computer 1 now runs **three** sessions: leader, frontend-worker and backend-worker (C1).
  The human sets up the extra worktree (protocol §2), e.g. `meta-hackathon-backend/` on a
  `backend/*` branch.
- The demo depends on Computer 1 and the phone being on one network. A hotspot is the
  backup (spec §13 demo safety plan). The GPU laptop must stay on AC power during the demo.
- 8 GB VRAM limits model size and context. Latency is measured in #13 before the agent
  goes live; if it is too slow, the demo uses cached Glimmer output for the demo room
  (`source` stays honest).
- `.env.example` (#19): add `GLIMMER_BASE_URL`, `GLIMMER_MODEL`, `MODEL_API_KEY`; drop
  `GLIMMER_API_KEY`.
