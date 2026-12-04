# Team Onboarding: Running the Four Agents

Three people, three computers, four Claude Code sessions. Each person uses their **own**
Claude subscription. The sessions talk to each other **only through GitHub** (issues,
comments, pull requests). The rules are in [`agent-protocol.md`](agent-protocol.md).

| Computer | Human | Session(s) | Working tree |
|---|---|---|---|
| 1 | repo owner | `leader` + `frontend-worker` (two terminals) | `meta-hackathon/` and `meta-hackathon-frontend/` |
| 2 | teammate A | `backend-worker` | own clone |
| 3 | teammate B | `simulation-worker` | own clone |

## 1. One-time setup on every computer

1. **GitHub access.** Accept the repository invitation (`kuyometa/meta-hackathon`, write
   access). Install Git and sign in (`git clone` over HTTPS with Git Credential Manager,
   or SSH).
2. **Claude Code.** Install it and sign in with your own Claude account.
3. **GitHub tools for the agent.** The agents read and write issues, comments and PRs.
   Give your session one of these (both are user-level, nothing is committed):
   - **GitHub CLI** (recommended): install `gh`, then run `gh auth login`.
   - **or the GitHub MCP server**: create a fine-grained personal access token for
     `kuyometa/meta-hackathon` with *Contents*, *Issues* and *Pull requests* read/write, then
     ```sh
     claude mcp add --scope user --transport http github https://api.githubcopilot.com/mcp/ \
       --header "Authorization: Bearer <YOUR_TOKEN>"
     ```
     Never paste the token into a repository file.
4. **Clone** (Computers 2 and 3):
   ```sh
   git clone https://github.com/kuyometa/meta-hackathon.git
   cd meta-hackathon
   ```
   Computer 1 uses the main clone for the leader and a worktree for the frontend
   (protocol §2).

Check: inside the clone, `claude` → `/agents` lists `leader`, `frontend-worker`,
`backend-worker` and `simulation-worker`.

## 2. Starting a session

```sh
git pull                                   # always start from an up-to-date main
claude --agent backend-worker              # or leader / frontend-worker / simulation-worker
```

Then paste the kickoff prompt for your role (§3), followed by the loop command (§4).

## 3. Kickoff prompts

The kickoff prompt is where **you, the human, grant permission** for this session to
commit and push to its own role branches and open pull requests (CLAUDE.md rule 4). It
never grants merging or pushing to `main`.

**leader** (Computer 1, `meta-hackathon/`):

```text
You are the leader. Read CLAUDE.md and docs/agent-protocol.md. Check the open issues and
PRs on kuyometa/meta-hackathon. If there is no backlog yet, propose the first batch of
issues (ADR-0001, the first contracts, the Muse Glimmer spike, one ready task per worker)
and show it to me before creating anything. You may create issues, labels, comments and
reviews, and commit/push leader/* branches and open PRs, after I approve each batch.
```

**workers** (replace `<role>` with `frontend`, `backend` or `simulation`):

```text
You are the <role>-worker. Read CLAUDE.md and docs/agent-protocol.md. Find open issues
labelled role:<role> and status:ready on kuyometa/meta-hackathon, claim the highest
priority one, and work it per the protocol. For this session I allow you to create
<role>/* branches, commit, push them and open pull requests for your claimed issues,
and to comment on issues and PRs. Never merge, never push to main, never add packages
without an approved issue. If nothing is ready, say so and stop.
```

## 4. Staying in sync: the work loop

A Claude Code session does not notice GitHub activity by itself. Each session runs a
recurring check with `/loop` so the four agents keep reacting to each other:

**workers**:

```text
/loop 10m Check GitHub per docs/agent-protocol.md §14: new comments, review requests and
review feedback on my issues and PRs, then ready issues for my role. Reply, fix, or
continue the current task. If nothing changed, say "no change" briefly.
```

**leader**:

```text
/loop 10m Check GitHub per docs/agent-protocol.md §14: new PRs to review, blocked
issues, questions addressed to the leader, and merged PRs whose dependents can move to
status:ready. Act within my earlier approvals; ask me before anything new.
```

Tips:

- 10 minutes is a good default; use `15m`–`20m` when things are quiet to save usage.
- Stop a loop by pressing `Esc` or closing the session. Start it again after a restart.
- Keep the terminal open while you want your agent to work.

## 5. What the humans still do

- **Merge** pull requests into `main` (after the leader's approval review). Agents never
  merge.
- Approve new dependencies, MCP servers, models and ADRs.
- Answer issues labelled `status:needs-human`.
- After a merge: `git pull` in your clone so your agent works on current `main`.

## 6. Repository settings (repo admin, once)

- **Branch protection** on `main` (Settings → Branches → Add rule): require a pull
  request, one approving review, and no force-push.
  The leader and frontend-worker share one GitHub account, so GitHub will not let the
  leader *approve* frontend or leader PRs (no self-approval). For those, the leader posts
  a "Comment" review and another teammate gives the required approval.
- **Labels** from protocol §4 (the leader creates them after approval, or an admin does it
  in Settings → Labels).
