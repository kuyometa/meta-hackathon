# meta-hackathon — Shared Project Instructions

AI-powered earthquake simulation and spatial risk analysis application built on
**Muse Glimmer**, **SAM 3.1** (segmentation) and **SAM 3D** (3D reconstruction).

This file is loaded by every Claude Code session on every team computer. Keep it short;
the full collaboration rules live in [`docs/agent-protocol.md`](docs/agent-protocol.md).

## Status

- **Phase: setup.** No application code exists yet. Do not scaffold or implement
  application modules until the leader opens an issue that asks for it.
- **Initial stack (accepted, pending final architecture approval):** React + TypeScript
  for `frontend/`, Python + FastAPI for `backend/`, Python for `simulation/`. The leader
  records this as ADR-0001; it becomes final once a human approves it and it is merged.
- **Muse Glimmer is provisional.** Its API capabilities are not verified yet. Nothing may
  depend on it until a verification spike is done and an ADR is merged (protocol §9).

## Team topology

Four independent Claude Code sessions on three computers. Each session runs **one**
project agent as its main agent, in its **own Git working tree**:

| Computer | Session | Working tree (example) | Start with |
|---|---|---|---|
| 1 | leader | `meta-hackathon/` (main clone) | `claude --agent leader` |
| 1 | frontend-worker | `meta-hackathon-frontend/` (`git worktree`) | `claude --agent frontend-worker` |
| 2 | backend-worker | own clone | `claude --agent backend-worker` |
| 3 | simulation-worker | own clone | `claude --agent simulation-worker` |

- The three workers run **concurrently** and independently; none waits on another except
  through explicit issue dependencies.
- The leader and frontend-worker share a computer but are **separate sessions**: they do
  not share context, do not edit each other's working tree, and coordinate only through
  GitHub, exactly like the remote workers.
- Setting up the Computer 1 worktree is described in protocol §2.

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
| `frontend/` | frontend-worker | Web UI, map and 3D rendering, Figma-to-code (React + TypeScript) |
| `backend/` | backend-worker | HTTP API, job orchestration, storage, auth (Python + FastAPI) |
| `simulation/` | simulation-worker | Earthquake physics, spatial risk scoring, SAM 3.1 / SAM 3D pipelines, provisional Muse Glimmer integration (Python library, no HTTP) |
| `contracts/` | leader (each change needs review from every affected owner) | API schemas (OpenAPI), simulation output formats |
| `contracts/scene/` | leader; co-designed by simulation-worker and frontend-worker | 3D rendering and physics interface (protocol §8) |
| `docs/`, `docs/adr/`, `CLAUDE.md`, `.claude/`, `.github/` | leader | Process, architecture decisions, agent definitions |

Existing ECC files in `.claude/agents/` and `.claude/skills/` are shared tooling: do not
edit or delete them; add project files alongside them.

## Workflow summary

- Task = GitHub Issue. Branch = `<role>/<issue#>-<slug>` (e.g. `backend/12-risk-endpoint`).
- Commits use Conventional Commits and reference the issue (`Refs #12`).
- PR body includes `Closes #<issue>`, a verification section, and a contract-impact note.
- Labels, comment templates, blocker and dependency rules: see `docs/agent-protocol.md`.
- Starting a session, kickoff prompts and the `/loop` work cycle: `docs/onboarding.md`
  and protocol §14.
