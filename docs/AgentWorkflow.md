# Agent workflow

How the coding agents that work on this repo are set up. The rules they follow
are in `AGENTS.md`.

## Graphify

- The **Graphify** knowledge graph lives in `graphify-out/`.
- Rebuild after code changes: `graphify update .` (or `graphify . --code-only` for a full rebuild).
- The `graphify` CLI must be on `PATH`, or use `python3 -m graphify`.
- To include docs/images in the graph, set `GOOGLE_API_KEY` (or another supported LLM key) and drop `--code-only`.

## Harness layout (`.opencode/`)

The agent harness lives in `.opencode/` and is part of this repo (tracked in git):

- `opencode.json` — agent models, MCP servers (playwright), plugins (graphify), commands, skills paths.
- `agents/` — `planner.md` (primary, glm-5.3), `build.md` (primary, deepseek-v4.1-flash), `reviewer.md` + `architect.md` (subagents).
- `commands/` — slash commands: `/test`, `/fix`, `/start`, `/graphify`.
- `skills/` — `task-planning` (full task lifecycle), `docs-sync` (doc-update protocol), `code-to-pen` (reverse-engineer code → .pen).
- `plugins/graphify.js` — injects a graphify-reminder before the first bash call when `graphify-out/graph.json` exists.
- MCP: `playwright` (local, via `npx -y @playwright/mcp`).

The task lifecycle (task-planning skill) refreshes the graphify knowledge graph after the reviewer confirms code is complete and before docs sync. Run `/graphify` for ad-hoc refresh.

### Per-task git branches

The task-planning workflow creates a git branch per task to isolate work:

- **At plan-writing time (Step 3a):** if the current branch is `main`/`master` and the working tree is clean, the planner runs `git checkout -b <slug>` (bare slug, no prefix — matches the `tasks/<slug>.md` filename). If the working tree on `main` is dirty, the planner stops and asks the user to commit/stash/discard before proceeding. If the current branch is anything other than `main`/`master`, the planner stays on it (no new branch — supports stacked tasks and release branches). If a branch named `<slug>` already exists, it switches to it (resume scenario).
- **At archive time (Step 10):** the task branch is left in place — the planner does NOT merge or delete it. The user merges, opens a PR, or deletes it manually. The archive commit (moving the plan MD into `tasks/archive/`) is made on the task branch.
