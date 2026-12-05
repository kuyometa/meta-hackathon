# Agent Collaboration Protocol

Applies to every Claude Code session working on `kuyometa/meta-hackathon`. The summary is
in `/CLAUDE.md`; this document is the source of truth when they differ.

## 1. Roles and sessions

| Agent | Computer | Definition | Responsibilities |
|---|---|---|---|
| leader | 1 | `.claude/agents/leader.md` | Breaks work into issues, assigns them, owns `contracts/`, `docs/`, ADRs and process files, reviews every PR, tracks dependencies and blockers, prepares merges for human approval. Coordinates the workers and never implements module code. |
| frontend-worker | 1 | `.claude/agents/frontend-worker.md` | Owns `frontend/`. Expo / React Native app, on-device 3D, Figma-driven design work. |
| backend-worker | 2 (C2); 1 (C1) for GPU work, ADR-0002 | `.claude/agents/backend-worker.md` | Owns `backend/`. API v1, model adapters, Glimmer agent runtime, module loader, session store. The two sessions take different issues and sign as C1/C2. |
| simulation-worker | 3 | `.claude/agents/simulation-worker.md` | Owns `simulation/`. Seeded engines, Safety Module definitions (earthquake first), SAM 3.1 / SAM 3D pipelines, playback keyframes. |

Up to five sessions on three computers (ADR-0002 adds backend-worker C1). Every session is independent: no shared conversation, no
shared memory, no shared working tree. Agents merge their own PRs after leader
approval (§12). **Humans** own every new dependency or MCP server, ADR approval, and every
decision the agents escalate.

## 2. Working trees

Each session works in its own Git working tree so that concurrent branches never collide.

**Computer 1** (leader and frontend-worker, separate terminals). The human sets this up
once; agents do not create or remove worktrees themselves:

```sh
# leader: the main clone
cd meta-hackathon
# frontend-worker: a separate worktree next to it
git worktree add ../meta-hackathon-frontend -b frontend/setup origin/main
cd ../meta-hackathon-frontend && claude --agent frontend-worker
# backend-worker (C1): GPU work for the self-hosted Glimmer (ADR-0002)
git worktree add ../meta-hackathon-backend -b backend/setup origin/main
cd ../meta-hackathon-backend && claude --agent backend-worker
```

Rules for Computer 1:

- The leader works only in `meta-hackathon/`, the frontend-worker only in
  `meta-hackathon-frontend/`, and the backend-worker (C1) only in
  `meta-hackathon-backend/`. None of them reads uncommitted files from, or edits, another
  session's tree.
- A branch can be checked out in only one worktree. The leader uses `main` (read-only,
  updated by `git pull`) or `leader/*` branches; the frontend-worker uses `frontend/*`.
- Being on the same machine does not create a shared channel. The leader reaches the
  frontend-worker through GitHub, the same way it reaches the other workers.

**Computers 2 and 3**: one ordinary clone each.

## 3. Communication channels

| Channel | Status | Use |
|---|---|---|
| GitHub Issues | **Active** | Tasks, progress, blockers, dependencies, decisions needing a human |
| GitHub Pull Requests | **Active** | Code integration and review |
| MCP Agent Mail | **Not configured** | Future: direct agent-to-agent messages and file reservations (§10) |

An agent must assume it **cannot** reach any other session except through GitHub. Do not
claim that another agent was notified unless the notification is a GitHub comment,
issue, review or PR you actually created.

**The leader coordinates and never substitutes.** If a worker's task is stuck, the leader
comments, re-plans, or escalates to a human. It does not spawn a local subagent or edit
the worker's module to do the task itself.

## 4. Labels

The leader creates these once, after a human approves (creating labels is an outward
action). Until they exist, write the same words in the issue body.

| Group | Labels |
|---|---|
| Role | `role:leader`, `role:frontend`, `role:backend`, `role:simulation` |
| Status | `status:ready`, `status:in-progress`, `status:blocked`, `status:in-review`, `status:needs-human` |
| Type | `type:feature`, `type:bug`, `type:contract`, `type:adr`, `type:spike`, `type:chore` |
| Priority | `priority:p0`, `priority:p1`, `priority:p2` |

## 5. Task assignment and concurrency

1. Only the leader creates task issues. Workers may open `type:bug` issues or propose tasks
   with `status:needs-human`.
2. Each task issue contains:
   ```markdown
   ## Goal
   ## Owner
   role:<role>, human: @<github-login>
   ## Scope (paths)
   ## Acceptance criteria
   - [ ] ...
   ## Dependencies
   Depends on #<n> | none
   ## Contract impact
   none | contracts/<file>
   ```
3. A task is `status:ready` only when its dependencies are merged, or when the contract it
   needs is merged in `contracts/` and the task can proceed against mocks.
4. A worker claims a task by commenting `Claimed` and switching the label to
   `status:in-progress`. One worker per issue; split it if two roles are needed.
5. **Keep all three workers busy at once.** The leader plans so that each worker has at
   least one `status:ready` issue. To make that possible:
   - merge contracts first, then let providers and consumers build in parallel against them;
   - each worker builds against fixtures and mocks, not against another worker's
     unmerged branch;
   - no two open issues assign the same file to different workers;
   - each module keeps its own dependency manifest and lockfile inside its own folder
     (`frontend/package.json`, `backend/pyproject.toml`, `simulation/pyproject.toml`), so
     concurrent PRs do not conflict on shared root files.

## 6. Progress reporting

Workers comment on their issue when they start, at each meaningful milestone, and when
they open a PR:

```markdown
**Progress** (<role>)
- Done: ...
- Next: ...
- Branch: <role>/<issue#>-<slug>
- Risks / ETA: ...
```

The leader posts a status summary on a tracking issue when a human asks for one.

## 7. Blockers and dependencies

**Blocker reporting.** When a worker cannot proceed after a short investigation:

1. Set `status:blocked` on the issue.
2. Comment:
   ```markdown
   **Blocked** (<role>)
   - Blocked by: #<issue> | contract | decision | environment | access
   - What I need: ...
   - From whom: role:<role> | human
   - What I can do meanwhile: ...
   ```
3. Switch to other ready work if there is any. Do not work around the blocker by editing
   another module.
4. The leader triages blockers, opens follow-up issues, or escalates with
   `status:needs-human`.

**Dependency management.**

- Dependencies are written as `Depends on #<n>` in the issue body; the leader keeps them
  current.
- Cross-module interfaces are **contract-first** in `contracts/`: OpenAPI for HTTP, JSON
  Schema or documented formats for simulation outputs and scene data. A contract change is
  its own `type:contract` PR, reviewed by the leader and every affected owner, and merged
  (§12) before implementations rely on it.
- Consumers may build against a merged contract with mocks or fixtures before the provider
  ships.
- New third-party packages, model checkpoints or MCP servers need an issue or ADR approved
  by a human. Model weights and datasets are never committed.

## 8. 3D rendering and physics interface

The simulation-worker produces physics results and 3D geometry; the frontend-worker renders
them. Their shared interface lives in `contracts/scene/`. Neither side defines it alone.

**Ownership.**

| Concern | Owner |
|---|---|
| Physics model, time stepping, numerical accuracy, units | simulation-worker |
| Rendering, animation playback, interaction, performance budget in the browser | frontend-worker |
| Interface documents in `contracts/scene/`, arbitration | leader |
| Transport (HTTP endpoints, job status, file delivery of scene data) | backend-worker, under `contracts/` OpenAPI |

**What the interface must specify** (exact formats are decided in the contract PR, not
here):

- room coordinate system, axes and units (meters, room-scale; no map or geo-referencing);
- static geometry for twin objects: primitives from `dimensionsM`, and GLB assets from the
  SAM 3D pipeline with scale and origin;
- time-varying playback: keyframe layout per object (position/rotation over time), how
  engine events (`wobble / slide / tip / fall / path_obstructed`) align with keyframes;
- hazard marker attributes attached to objects (severity, event type);
- size and latency budgets the frontend can render;
- a version field, and a small fixture set that both sides test against.

**Process.**

1. The leader opens one `type:contract` issue labelled `role:simulation` and
   `role:frontend`.
2. The simulation-worker drafts the contract and fixtures. The frontend-worker comments on
   rendering feasibility, data size and missing fields. Both iterate on the issue, not in
   each other's code.
3. The PR changing `contracts/scene/` needs approving reviews from **both** workers and the
   leader; then its author merges it (§12).
4. After merge, both build in parallel: the simulation side produces output that validates
   against the fixtures, and the frontend side renders the fixtures.
5. Any later change to the interface repeats steps 1–3 and bumps the version. Disagreements
   go to the leader, then to a human.

## 9. Provisional items

**Models (Muse Glimmer, SAM 3.1, SAM 3D).** The spec puts all three in scope behind
backend adapters, but nobody has verified their real access, quotas, latency or output formats yet.
Until they are verified:

- Every model feature ships **mock-first** with a labelled fallback (`live | cached | demo
  | fallback`); the P0 flow must complete with every model unreachable.
- No contract field or task may assume a provider capability the spikes have not confirmed.
- The leader keeps p0 `type:spike` issues open to verify access against official
  documentation or a minimal call. They record what works and what does not, with sources,
  and never commit keys. Glimmer goes to backend-worker (adapter owner); SAM 3.1 / SAM 3D go
  to simulation-worker (pipeline owner).
- A follow-up ADR records the verified capabilities and any scope change.

**Stack.** Spec §6 and ADR-0001: Expo + React Native + TypeScript app, Python + FastAPI
backend, Python simulation library. Final once a human approves ADR-0001.

## 10. Future MCP Agent Mail

Planned: a shared MCP Agent Mail server for direct messages and advisory file reservations
across all four sessions. **Status: not configured, not tested.**

Until the leader records a successful end-to-end test below, agents must not call, rely
on, or report results from Agent Mail tools, even if a tool with a similar name appears.

Planned usage once enabled:

| Concern | Mapping |
|---|---|
| Agent identities | `leader`, `frontend-worker`, `backend-worker`, `simulation-worker` (one per session, also for the two sessions on Computer 1) |
| Thread id | GitHub issue number (`issue-<n>`), so mail and issues stay linked |
| File reservations | Reserve only paths you own (see the ownership table in `CLAUDE.md`); release them when the PR opens |
| Source of truth | GitHub Issues and PRs remain authoritative. Every decision made in mail is copied into the issue. |

Enablement checklist (leader, with human approval):

- [ ] Server deployed and reachable from all three computers
- [ ] MCP config added for each of the four sessions (by its human)
- [ ] Each agent registered with the identity above
- [ ] Round-trip test: leader → each worker → leader, recorded in an issue
- [ ] This section updated to **Status: active** in a merged PR

## 11. Branches, commits and pull requests

- Branch from up-to-date `main` in your own working tree: `<role>/<issue#>-<slug>`.
- Conventional Commits (`feat(backend): ...`), referencing the issue.
- **Commit and push on your own, when it is meaningful** — not on a timer:
  - commit when a coherent step is done and builds/passes its tests (a function with its
    test, an endpoint, a screen, a contract draft); one logical change per commit;
  - push after each commit or small group of commits, so others see progress and the
    work is backed up; always push before opening a PR, before a review round and before
    ending a session;
  - do not commit broken or half-written code just to save it, and do not let finished
    work sit uncommitted for hours.
- **No AI attribution.** Commits and PRs appear as the human's own work: no
  `Co-Authored-By: Claude`, no "Generated with Claude Code", no mention of Claude or AI
  in commit messages or PR bodies. The project `.claude/settings.json` turns the
  automatic trailers off; do not add them by hand. Each computer's `git config
  user.name` / `user.email` is its human's GitHub identity.
- Open PRs early as **draft** if feedback is needed; mark them ready when acceptance
  criteria and verification pass.
- PR body:
  ```markdown
  Closes #<issue>

  ## Summary
  ## Verification
  - build / type check / lint / tests: <commands and results>
  ## Contract impact
  none | contracts/<file> (PR #)
  ## Screenshots / Figma (frontend)
  ```

## 12. Code review and merge

1. The PR author runs the `verification-loop` checks relevant to the change and reports the
   real results, failures included.
2. The leader reviews every PR. A PR touching another owner's paths or `contracts/` also
   needs that owner's review; `contracts/scene/` needs both simulation and frontend (§8).
3. The leader reviews and then posts its verdict as a PR comment (several roles share a
   GitHub account, so a GitHub "Approve" is not always possible):
   ```markdown
   **Leader review: APPROVED** for <head-commit-sha>
   ```
   or `**Leader review: CHANGES REQUESTED**` with the reasons. A GitHub review may be
   added where the account allows it.
4. **The author agent merges its own PR**, without asking its human, when all hold:
   - the latest leader comment is `APPROVED` for the PR's **current** head commit (new
     commits after approval need a new approval);
   - any other required owner approvals (§7, §8) are in;
   - the branch is up to date with `main` and the checks it runs locally pass.
   Merge with squash and delete the branch (`gh pr merge <n> --squash --delete-branch`).
   The squash message is the PR title plus `Closes #<n>`, with no AI attribution.
   The leader merges PRs it authored itself (ADRs, contracts, docs) after its human says
   OK in the leader session and, for contracts, after every affected owner approved.
5. No branch protection is used; these rules are the gate. Never push to `main`
   directly, never force-push `main`, never merge without the approval above.
6. After a merge, the author comments `Merged` on the issue. The leader moves dependent
   issues to `status:ready`. Every session runs `git pull` on `main` and merges `main`
   into its open branch before continuing.

## 13. Escalate to a human when

- a release, deletion, force-push, or access change is needed, or a merge outside §12;
- a new dependency, model, dataset, MCP server or paid service is proposed;
- two owners disagree on a contract, including the 3D/physics interface;
- requirements are ambiguous in a way that changes the design;
- a provisional item (Muse Glimmer, stack) would need to become a commitment;
- anything touches secrets, credentials or personal data.

## 14. Session start and the work loop

Sessions do not see GitHub activity on their own. Every session follows this cycle; the
human starts it with a kickoff prompt and keeps it running with `/loop` (setup and exact
prompts: [`onboarding.md`](onboarding.md)).

**On start**: `git pull` on `main` (or merge `main` into your open branch), then read open
issues and PRs that concern your role.

**Each loop tick** (default every 10 minutes), in this order:

1. Answer what is addressed to you: new comments on your issues, review feedback on your
   PRs, review requests, `@`-mentions of your role (e.g. "frontend-worker:").
2. Continue your current claimed issue; post a §6 progress comment at milestones.
3. Workers with nothing in progress: claim the next `status:ready` issue for your role.
   Leader: review new PRs, triage `status:blocked`, move dependents to `status:ready`
   after merges, and keep every worker supplied with ready work.
4. If nothing changed, do nothing visible: no "still waiting" comments on GitHub.

**Addressing another agent.** Start the comment with the target role, e.g.
`**To: backend-worker**`, on the issue or PR the question is about. Several roles share
GitHub accounts, so the role name, not the GitHub login, identifies the recipient. Sign
every comment with your role (the §6/§7 templates already do).

**Permissions.** Committing, pushing your own `<role>/*` branches, opening PRs and
merging them under §12 are standing permissions: do them without asking. Anything beyond
that (new packages, deleting things, editing another module, changing contracts without
review) is asked of the human in that session or escalated with `status:needs-human`.
