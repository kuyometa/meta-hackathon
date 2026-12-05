# meta-hackathon — Shared Project Instructions

**SafeTwin AI**: a mobile home-safety app for injury prevention (case A2: Health &
Wellbeing). Scan a room → user-confirmed digital twin → on-device 3D → pluggable Safety
Modules (Earthquake is P0) → AI agent recommendations → fix and compare. Built on
**Muse Glimmer** (attribute estimates and agent), **SAM 3** via fal.ai (detection), **SAM 3D**
(whole-room meshes) and **MuJoCo** physics with an independent verifier (spec v3, ADR-0004).

**Source of truth for scope, stack and contracts:**
[`docs/spec/SafeTwin-AI-Project-Specification.md`](docs/spec/SafeTwin-AI-Project-Specification.md)
(with [`roadmap.md`](docs/spec/roadmap.md) and the [team guide](docs/spec/SafeTwin-AI-Team-Guide.md)).
How the spec maps onto our folders and roles: [ADR-0001](docs/adr/0001-stack-and-module-ownership.md),
updated for spec v3 by [ADR-0004](docs/adr/0004-spec-v3-mujoco-pipeline.md).
Deadline: **Dec 6, 13:00** (submission). Build only the spec's P0 list unless an issue says otherwise.

This file is loaded by every Claude Code session on every team computer. Keep it short;
the full collaboration rules live in [`docs/agent-protocol.md`](docs/agent-protocol.md).

## Status

- **Phase: build (hackathon).** Implement only what an assigned issue asks for.
- **Stack (spec §6, ADR-0001, ADR-0004):** Expo + React Native + TypeScript mobile app in
  `frontend/`, 3D as a bundled three.js page inside `react-native-webview` (no web map, no
  map library); Python + FastAPI in `backend/`; Python library (SAM pipelines, physics
  prep, MuJoCo engine `physics_mujoco`, rocking-block verifier, modules) in `simulation/`,
  with `physics_shake` kept as a labelled fallback; JSON Schema + OpenAPI + fixtures in
  `contracts/`.
- **Muse Glimmer is self-hosted on Computer 1** (ADR-0002); the backend and the Glimmer
  server run there for the demo, and the phone connects over Wi-Fi or a hotspot.
- **Whole-room 3D via fal.ai** (ADR-0003): SAM 3 + SAM 3D calls only from Computer 1
  (`FAL_KEY`), the demo room generated once and cached, tests use fixtures.
- **Models are behind adapters with labelled fallbacks.** Muse Glimmer, SAM 3.1 and SAM 3D
  access is unverified until the spikes report. The P0 flow must work with every model
  unreachable (`source: live | cached | demo | fallback`). See protocol §9.

## Team topology

Independent Claude Code sessions on three computers. Each session runs **one**
project agent as its main agent, in its **own Git working tree**:

| Computer | Session | Working tree (example) | Start with |
|---|---|---|---|
| 1 (GPU) | backend-worker (C1) | own clone or `meta-hackathon-backend/` | `claude --agent backend-worker`: **all** `role:backend` issues, incl. local Glimmer (ADR-0002) and fal.ai (ADR-0003) |
| 2 | leader | `meta-hackathon/` (main clone) | `claude --agent leader` |
| 2 | frontend-worker | `meta-hackathon-frontend/` (`git worktree`) | `claude --agent frontend-worker` |
| 3 | simulation-worker | own clone | `claude --agent simulation-worker` |

- Four sessions, one per role. There is no backend-worker (C2) any more; Computer 1 runs
  only the backend, which also hosts Glimmer and makes every fal.ai call.
- The three workers run **concurrently** and independently; none waits on another except
  through explicit issue dependencies.
- The leader and frontend-worker share Computer 2 but are **separate sessions**: they do
  not share context, do not edit each other's working tree, and coordinate only through
  GitHub, exactly like the remote workers.
- Setting up the Computer 2 worktree is described in protocol §2.

## Hard rules (all agents)

1. **GitHub is the only shared channel** until the Agent Mail server is configured *and*
   tested (protocol §10). Other sessions cannot see your context, even on the same computer.
2. **The leader coordinates workers; it never replaces them.** No session may spawn a
   local subagent to do a worker role's task. Write an issue or comment instead. (ECC
   helper agents such as `code-reviewer` may still be used for your own work.)
3. **Everything reaches `main` through a pull request the leader approved.** The author
   agent merges its own PR (squash) only after the leader's approval for the current head
   commit (protocol §12). Never push directly to `main`, never force-push `main` or
   another role's branch.
4. **Agents commit, push and merge on their own** within rule 3 and their module, at
   meaningful points (protocol §11), without asking each time. Commits look like the
   human's own work: no Claude/AI attribution, co-author trailers or "Generated with"
   lines in commits, PRs or comments' commit messages.
5. **Work only in your own working tree and inside your module ownership.** Changes
   outside it need an issue and an approving review from the owner.
6. **No new packages, MCP servers or global installs** without an approved issue/ADR.
7. **Never commit secrets**, model weights, large datasets or `.env` files.

## Module ownership

| Path | Owner | Scope |
|---|---|---|
| `frontend/` | frontend-worker | Expo / React Native app: screens (incl. confirm objects), navigation, camera, `SafeTwinApi` client (Mock + Http), three.js WebView 3D room, hazard markers, playback, before/after, Figma-to-code |
| `backend/` | backend-worker | FastAPI API v1, model adapters (Glimmer, SAM 3.1, SAM 3D: keys, timeouts, fallback), Glimmer agent runtime, rule fallback, source library, module loader, session store |
| `simulation/` | simulation-worker | Seeded engines (`physics_mujoco`, `physics_shake` as fallback, later `static_rules`), physics prep (scaling, CoACD, MJCF), verifier, module definitions in `simulation/modules/<id>/`, SAM 3 / SAM 3D pipelines, playback keyframes (Python library, no HTTP, no keys) |
| `contracts/` | leader (each change needs review from every affected owner) | JSON Schemas (spec §6.1, §7), OpenAPI v1, canonical fixtures in `contracts/fixtures/` |
| `contracts/scene/` | leader; co-designed by simulation-worker and frontend-worker | 3D scene and playback interface (protocol §8) |
| `docs/`, `docs/adr/`, `docs/spec/`, `CLAUDE.md`, `.claude/`, `.github/`, README, LICENSE, `.env.example` | leader | Spec, process, architecture decisions, agent definitions |

Existing ECC files in `.claude/agents/` and `.claude/skills/` are shared tooling: do not
edit or delete them; add project files alongside them.

## Workflow summary

- Task = GitHub Issue. Branch = `<role>/<issue#>-<slug>` (e.g. `backend/12-risk-endpoint`).
- Commits use Conventional Commits and reference the issue (`Refs #12`).
- PR body includes `Closes #<issue>`, a verification section, and a contract-impact note.
- Labels, comment templates, blocker and dependency rules: see `docs/agent-protocol.md`.
- Starting a session, kickoff prompts and the `/loop` work cycle: `docs/onboarding.md`
  and protocol §14.
