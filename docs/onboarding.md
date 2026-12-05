# Team Onboarding: Running the Four Agents

Three people, three computers, four Claude Code sessions. Each person uses their **own**
Claude subscription. The sessions talk to each other **only through GitHub** (issues,
comments, pull requests). The rules are in [`agent-protocol.md`](agent-protocol.md).

| Computer | Human | Session(s) | Working tree | Step-by-step file |
|---|---|---|---|---|
| 1 (Windows, GPU) | Ömer | `backend-worker` (C1): all backend issues, local Glimmer, fal.ai | own clone or `meta-hackathon-backend/` | [`setup/computer1-backend.txt`](setup/computer1-backend.txt) |
| 2 (Mac) | Ufuk | `leader` + `frontend-worker` (two terminals) | `meta-hackathon/` and `meta-hackathon-frontend/` | [`setup/computer2-leader-frontend.txt`](setup/computer2-leader-frontend.txt) |
| 3 (Mac) | Yiğit | `simulation-worker` | own clone | [`setup/computer3-simulation.txt`](setup/computer3-simulation.txt) |

Each person's Claude plan carries one or two sessions, which spreads usage across the three
accounts. There is one backend session (C1); the former Computer 2 backend session (C2)
is retired.

The `.txt` files list exactly what to paste into the terminal, in order.

## How the team works

- The **leader** splits the work into GitHub issues, one role each, so all three workers
  are busy at the same time.
- Each **worker** claims a ready issue, works on its own `<role>/<issue#>-<slug>` branch,
  **commits and pushes on its own** at meaningful points (a finished, tested step; not on
  a timer), and opens a PR.
- The leader reviews the PR and comments `**Leader review: APPROVED** for <sha>`.
- The **author merges its own PR** (squash), then everyone pulls `main`.
- Every session keeps checking GitHub with `/loop`, so the agents react to each other's
  comments, reviews and merges.
- No branch protection: the approval rule in protocol §12 is the gate.

## Commits look like your own

- Each computer's Git identity is its human's GitHub account (`git config user.name` /
  `user.email`), so commits and pushes appear under your own name.
- `.claude/settings.json` turns off Claude's commit trailers and PR footers; the protocol
  forbids adding them by hand.

## One-time setup (every computer)

1. Accept the GitHub invitation to `kuyometa/meta-hackathon` (write access).
2. Install Git, the GitHub CLI (`gh`) and Claude Code; sign in to each with **your own**
   accounts.
3. Set your Git identity to your GitHub account.
4. Clone the repository (Computer 2 also creates the frontend worktree, protocol §2).

Check: inside the clone, `claude` → `/agents` lists `leader`, `frontend-worker`,
`backend-worker` and `simulation-worker`.

## Starting a session

1. `git pull` on `main`.
2. `claude --agent <role>`.
3. Paste the kickoff prompt from your `.txt` file.
4. Paste the `/loop` command from your `.txt` file. Keep the terminal open while you want
   the agent to work; `Esc` stops the loop.

## What the humans still do

- Approve new dependencies, MCP servers, models and ADRs.
- Answer issues labelled `status:needs-human` and questions in your own session.
- Give the leader's own PRs (ADRs, contracts, docs) an OK in the leader session.
- Watch usage: each `/loop` tick uses your Claude plan. Use `15m`–`20m` when it is quiet.
