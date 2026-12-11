# logbook — kanban for ai agents

[![CI](https://github.com/bosun-sh/logbook/actions/workflows/ci.yml/badge.svg)](https://github.com/bosun-sh/logbook/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@bosun-sh/logbook)](https://www.npmjs.com/package/@bosun-sh/logbook)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)

logbook is a file-system kanban board for autonomous AI agents. It tracks epics, stories, tasks, and context entries across a structured lifecycle so agents and humans share a single source of truth without context bloat.

→ **new here?** see [quickstart.md](quickstart.md) to get running in 5 minutes.

## why logbook

autonomous agents work in parallel, forget context across sessions, and have no shared task state. logbook solves three problems:

- **human visibility** — agents record every task they touch in a file the whole team can read and diff
- **agent coordination** — `task.current` resolves FIFO per-session, so multiple agents can't claim the same task
- **context budget** — structured JSONL with a DuckDB optional query layer lets agents find relevant records without loading the whole store

v2 adds: *epics → stories → tasks* hierarchy, reusable *context entries* (knowledge that survives across tasks), and Linear two-way sync as a first-class plugin.

## quickstart

```bash
npm install -g @bosun-sh/logbook     # install the CLI
logbook init                         # scaffold .logbook/, configure MCP, optionally set up Linear
logbook task:create \
  --title "Implement login endpoint" \
  --description "JWT auth, see docs/auth.md" \
  --definition-of-done "Tests pass and endpoint is documented" \
  --project myapp --milestone v1
logbook task:list --status "*"
```

see [quickstart.md](quickstart.md) for the full walkthrough including Linear sync.

for one-off local use, run commands through your package manager, for example
`npx @bosun-sh/logbook --help` or `bunx @bosun-sh/logbook --help`.

## workspace layout

`logbook init` creates the following structure through `workspace.init`:

```
.logbook/
├── config.json           # workspace config (Linear credentials, hook overrides)
├── workspace.json        # workspace metadata
├── hooks/
│   ├── review-spawn/     # spawns a reviewer agent on pending_review
│   │   ├── config.json
│   │   └── script.mjs
│   └── need-info-notify/ # notifies user when a task needs info
│       ├── config.json
│       └── script.mjs
└── storage/
    ├── epics.jsonl
    ├── stories.jsonl
    ├── tasks.jsonl
    ├── cycles.jsonl      # created on the first cycle write
    ├── context-entries.jsonl
    ├── external-links.jsonl
    ├── sync-events.jsonl
    └── sync-conflicts.jsonl
```

add `.logbook/storage/` to `.gitignore` to keep runtime data out of version control:

```gitignore
.logbook/storage/
```

## mcp tools by plugin

connect `logbook mcp` as an MCP server and call any of the 53 tools below.

### task plugin

| Tool ID | Purpose |
|---------|---------|
| `task.create` | Create a task in backlog |
| `task.get` | Load one task by id |
| `task.list` | List tasks (default status: `in_progress`) |
| `task.current` | Claim and return the highest-priority in-progress task for this session |
| `task.update` | Transition task status, add comments, reply to need_info |
| `task.edit` | Edit mutable fields without status change |
| `task.assign.session` | Assign a session to a task |
| `task.assign.model` | Assign a model to a task |
| `task.assign.phase-model` | Set a per-phase model override |
| `task.estimate` | Compute or re-compute a Fibonacci estimation |

tasks take an optional `category` (1-32 characters of `a-z`, `0-9`, `-`, `_`, starting with a letter, e.g. `feature`, `debt`, `bug`, `chore`) on `task.create` and `task.edit`, and an optional `cycleId` on `task.create`. `task.list` filters by both. Tasks stored before these fields existed read as uncategorized and outside any cycle.

`task.current` priority chain: session-owned in_progress → unassigned in_progress → orphaned in_progress (dead session) → highest-priority todo (auto-transitions) → `no_current_task` error.

### epic plugin

| Tool ID | Purpose |
|---------|---------|
| `epic.create` | Create an epic |
| `epic.get` | Load one epic |
| `epic.list` | List epics |
| `epic.update` | Update an epic |
| `epic.delete` | Tombstone an epic |

### cycle plugin

| Tool ID | Purpose |
|---------|---------|
| `cycle.create` | Create a planned cycle: `name`, `start`/`end` (YYYY-MM-DD), `capacity`, `onEarlyFinish` |
| `cycle.get` | Load one cycle |
| `cycle.list` | List cycles in calendar order, optionally by status |
| `cycle.update` | Edit the plan of a cycle that is not closed |
| `cycle.start` | `planned` → `active`; at most one active cycle per workspace |
| `cycle.close` | `active` → `closed`; reports tasks neither done nor canceled (they stay assigned) |
| `cycle.delete` | Tombstone a cycle; with tasks assigned it needs `force`, which unassigns them |
| `cycle.assign.task` | Put a task in a cycle, move it to another, or unassign it (`cycleId: null`) |
| `cycle.goal.add` / `cycle.goal.update` / `cycle.goal.remove` | Manage goals: title, outcome, linked `epicIds` and `taskIds` |
| `cycle.status` | For the active cycle (or `id`): points done / in progress / remaining per category vs the capacity mix, and `next` |

a cycle's `capacity` is the planned mix in percent of estimate points (Fibonacci) per category, e.g. `{"feature": 70, "debt": 30}`; keys are categories and the percents sum to at most 100. `onEarlyFinish` is `pull-backlog:<category>`, `start-next` or `idle` (default), for the dispatcher to read when `cycle.status` returns `next: null`. Limits: 32 goals per cycle, 200 linked ids per goal list, 16 categories per mix.

`cycle.status` counts `done` as done, `in_progress` and `pending_review` as in progress and everything else except `canceled` as remaining; tasks without a category count as `uncategorized`. `next` is the ready task (todo first, then backlog, then by priority) in the category furthest below its capacity share of the points already started or done.

### story plugin

| Tool ID | Purpose |
|---------|---------|
| `story.create` | Create a story within an epic |
| `story.get` | Load one story |
| `story.list` | List stories |
| `story.update` | Update a story |
| `story.delete` | Tombstone a story |

### context plugin

| Tool ID | Purpose |
|---------|---------|
| `context.create` | Create a reusable context entry |
| `context.get` | Load one context entry |
| `context.list` | List context entries |
| `context.update` | Update a context entry |
| `context.delete` | Tombstone a context entry |
| `context.attach` | Attach a context entry to an epic, story, or task |
| `context.detach` | Remove an attachment |
| `context.search` | Full-text search over context entries |

### sync plugin (Linear)

| Tool ID | Purpose |
|---------|---------|
| `sync.linear.pull` | Pull issues from Linear into logbook (since-cursor pagination) |
| `sync.linear.push` | Push logbook tasks to Linear |
| `sync.linear.setup` | Configure Linear sync from a team URL or explicit ids |
| `sync.linear.status` | Check Linear configuration and connectivity |
| `sync.conflicts.list` | List unresolved sync conflicts |
| `sync.conflicts.resolve` | Resolve a conflict (`use_local`, `use_remote`, or `manual`) |

### board plugin

| Tool ID | Purpose |
|---------|---------|
| `board.render` | Render every board under a root as one read-only HTML kanban |

`logbook board` scans `--root` (default: cwd, up to 6 levels deep) for `.logbook/` boards and writes a single self-contained HTML file (default `~/.cache/logbook/board.html`) with tasks waiting on you (`need_info`, `blocked`, `pending_review`) first. Boards that fail to load are reported as warnings; nothing is written to any board.

### workspace plugin

| Tool ID | Purpose |
|---------|---------|
| `workspace.init` | Initialize or re-scaffold the `.logbook/` workspace |
| `workspace.status` | Report workspace health and provider status |

### hook plugin

| Tool ID | Purpose |
|---------|---------|
| `hook.list` | List registered hooks |
| `hook.run` | Run a hook manually |

### plugin plugin

| Tool ID | Purpose |
|---------|---------|
| `plugin.list` | List all registered plugins and their tool IDs |

## cli

every tool is available as `logbook <tool-id-with-colons>`:

```bash
# preferred onboarding
logbook init
logbook init --mcp-client claude --no-linear
logbook init --mcp-client codex --no-linear

# board across repos
logbook board --root ~/repos --out /tmp/board.html --open

# workspace
logbook workspace:init
logbook workspace:status

# tasks
logbook task:create --title "x" --description "y" --definition-of-done "z" --project p --milestone m
logbook task:list --status "*"
logbook task:list --status in_progress
logbook task:current
logbook task:update --id <uuid> --new-status pending_review
logbook task:edit --id <uuid> --title "New title"

# cycles
logbook cycle:create --name "Sprint 1" --start 2026-12-01 --end 2026-12-14 --capacity '{"feature":70,"debt":30}'
logbook cycle:assign:task --task-id <uuid> --cycle-id <uuid>
logbook cycle:goal:add --cycle-id <uuid> --title "Ship cycles" --outcome "mate plans work"
logbook cycle:start --id <uuid>
logbook cycle:status
logbook task:list --status "*" --cycle-id <uuid> --category debt

# epics and stories
logbook epic:create --title "Auth" --description "Login and session management" --outcome "Users can log in"
logbook story:create --epic-id <uuid> --title "JWT login" --description "..." --user-value "Users can authenticate"

# context
logbook context:create --title "Auth spec" --body "Use JWT RS256. See docs/auth.md."
logbook context:attach --context-entry-id <uuid> --task-id <uuid>

# Linear sync
logbook sync:linear:setup --team-url https://linear.app/<workspace>/team/<team>
logbook sync:linear:pull
logbook sync:linear:push --dry-run
logbook sync:linear:status

# v1 aliases (still work, emit a compatibility warning)
logbook create-task --title "..." --definition-of-done "..." --predicted-k-tokens 3
logbook list-tasks --status in_progress
```

`logbook init --mcp-client codex` writes project-local Codex MCP config to `.codex/config.toml`, preserving existing local TOML sections. Older global `~/.codex/config.toml` Logbook entries may need manual removal.

all commands write a single-line JSON envelope to stdout:

```json
{"ok":true,"data":{"task":{...}}}
{"ok":false,"error":{"code":"not_found","message":"task abc was not found"}}
```

## library

`openWorkspace(root)` runs the same tools in-process, without spawning the CLI: same validation, same JSONL files, same `operationId` journal. Every call resolves to the CLI's envelope and does not throw on domain errors.

```ts
import { openWorkspace } from "@bosun-sh/logbook"

const logbook = openWorkspace("/path/to/repo") // the directory that holds .logbook/

const created = await logbook.tasks.create({
  title: "Pay down debt",
  description: "...",
  definitionOfDone: "...",
  project: "myapp",
  milestone: "v1",
  category: "debt",
})
if (!created.ok) throw new Error(created.error.message)

await logbook.tasks.updateStatus({ id: created.data.task.id, newStatus: "todo" })
await logbook.tasks.comment({ id: created.data.task.id, content: "picked up" })
const status = await logbook.cycles.status({})
```

| Group | Methods |
|-------|---------|
| `tasks` | `create`, `get`, `list`, `edit`, `updateStatus`, `comment`, `estimate` |
| `epics` | `create`, `get`, `list`, `update`, `delete` |
| `stories` | `create`, `get`, `list`, `update`, `delete` |
| `cycles` | `create`, `get`, `list`, `update`, `start`, `close`, `delete`, `assignTask`, `addGoal`, `updateGoal`, `removeGoal`, `status` |

inputs and results are the tool inputs and `data` documented above; the package exports the `Task`, `Epic`, `Story`, `Cycle`, `CycleStatusReport` and `ToolResult` types. concurrency is the CLI's: each write rewrites one JSONL file through an atomic rename, and calls that pass an `operationId` go through the DuckDB operation journal, which refuses a second concurrent writer (`writer_conflict`) in this or another process. writes without an `operationId` are not fenced against another process writing the same file at the same moment; keep one writer per workspace, or pass `operationId` for mutations that must not be lost.

## linear integration

### setup

The preferred setup path is `logbook init`, which prompts for Linear sync setup.
To configure Linear separately:

1. create a Linear API key at **Linear → Settings → API → Personal API keys**
2. add it to `.env` or export it in your shell:
   ```bash
   echo "LINEAR_API_KEY=lin_api_..." >> .env
   ```
3. configure Logbook from your Linear team URL:
   ```bash
   logbook sync:linear:setup --team-url https://linear.app/bosun/team/BOSUN
   ```

The setup command resolves the workspace and team ids and writes the public config to `.logbook/config.json`.
It never writes the API key there. To let setup write `.env` for you, pass the token once:

```bash
logbook sync:linear:setup \
  --team-url https://linear.app/bosun/team/BOSUN \
  --api-token lin_api_... \
  --write-env
```

Manual setup is also supported:

```bash
logbook sync:linear:setup \
  --workspace-id <workspace-id> \
  --team-id <team-id>
```

This produces a `linear` block like:

   ```json
   {
     "linear": {
       "apiTokenEnv": "LINEAR_API_KEY",
       "workspaceId": "your-workspace-id",
       "defaultTeamId": "your-team-id"
     }
   }
   ```

### pull / push

when Logbook runs through MCP, task-facing tools automatically pull before the call and push successful task writes back to Linear. the explicit commands below are still available for manual refreshes, dry runs, and targeted syncs.

```bash
# pull issues from Linear since the last cursor
logbook sync:linear:pull

# pull with options
logbook sync:linear:pull --dry-run --team-id <id>

# push logbook tasks to Linear
logbook sync:linear:push

# push only specific tasks
logbook sync:linear:push --task-ids '["task_abc","task_xyz"]' --dry-run

# check status (connectivity + cursor position)
logbook sync:linear:status --check-provider
```

### conflicts

when the same record is modified in both logbook and Linear, a conflict entry is written to `sync-conflicts.jsonl`:

```bash
logbook sync:conflicts:list
logbook sync:conflicts:resolve --id <conflict-uuid> --resolution use_local
# resolutions: use_local | use_remote | manual
```

conflict states: `open` → `resolved` or `ignored`.

### external links

bidirectional `linear:<id>` mappings are stored in `external-links.jsonl` and updated automatically by pull/push.

## hooks

hooks execute shell commands on task lifecycle events. configuration lives in `.logbook/hooks/<id>/config.json`:

```json
{
  "id": "need-info-notify",
  "event": "task.status_changed",
  "condition": { "status": "need_info" },
  "command": ["node", ".logbook/hooks/need-info-notify/script.mjs"],
  "timeoutMs": 5000
}
```

two hooks are materialized by `workspace.init`:

- **`need-info-notify`** — prints the blocking comment when a task moves to `need_info`
- **`review-spawn`** — creates a review task and spawns a reviewer agent when a task moves to `pending_review`

hooks are stateless — execute and forget. the `command` field is an argv array; no shell expansion is performed.

## environment variables

| Variable | Default | Description |
|----------|---------|-------------|
| `LOGBOOK_WORKSPACE_ROOT` | `process.cwd()` | workspace root used by the compiled binaries |
| `LOGBOOK_LOG_LEVEL` | `warn` | log level: `debug`, `info`, `warn`, `error` |
| `LINEAR_API_KEY` | — | Linear API token (or the env var named in `linear.apiTokenEnv`) |

## optional duckdb index

logbook uses `@duckdb/node-api` to run ad-hoc SQL over the canonical JSONL files. the index is in-memory — no separate index file is written or maintained:

```sql
-- example: find all in_progress tasks for a specific project
SELECT id, title, status FROM read_json_auto('.logbook/storage/tasks.jsonl', format='newline_delimited')
WHERE status = 'in_progress' AND project = 'myapp'
```

the DuckDB path is opt-in via `workspace.status` and is non-canonical — the JSONL files remain the source of truth.

## migrating from v1

if your project has a `tasks.jsonl` at the repository root, `workspace.init` detects it and migrates all records to `.logbook/storage/tasks.jsonl` automatically:

- field names renamed from `snake_case` to `camelCase`
- `kind: "task"` injected on every record
- v1 comment shape converted to v2 shape

v1 CLI commands (`create-task`, `list-tasks`, `current-task`, `update-task`, `edit-task`, `init`) remain registered and emit a `compatibility_mapping_applied` warning. remove the deprecated commands from your scripts when ready.

see `CHANGELOG.md` for the full v2.0.0 breaking-change list.

## stack

- **runtime**: Node.js / TypeScript
- **effect system**: Effect.ts — all async operations and errors modeled as `Effect<A, E, R>`
- **architecture**: ohtools plugin registry, hexagonal adapters (CLI + MCP), vertical slices per entity
- **persistence**: JSONL — append-only, one record per line, full-scan reads; DuckDB for optional ad-hoc queries
- **validation**: Zod at every public boundary (MCP input, CLI flags, filesystem reads)

## contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup instructions, the CI gate to run before a PR, and the Conventional Commits message format required.

## license

[Apache-2.0](LICENSE)

For retries after a lost mutation response, see [durable operation identities](docs/operation-identity.md), including receipt lookup and recovery limits.
