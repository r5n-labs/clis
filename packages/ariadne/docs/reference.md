# Command reference

[Ariadne](../README.md) / Command reference

Every command runs inside a git working tree and finds the repository root itself. Commands other than `init`, `hooks` and `hook` need `.ari/` (run `ari init` first).

## Global options and exit codes

| Option | Meaning |
| --- | --- |
| `--json`, `-j` | Write exactly one JSON document to stdout. Accepted before or after the command name, and only by commands marked JSON below |
| `--help`, `-h` | Text help; with `--json`, the whole CLI (or one command) as JSON |
| `--version`, `-v` | The version; with `--json`, `{ "name": "Ariadne", "bin": "ari", "version": "..." }` |

| Code | Meaning |
| --- | --- |
| 0 | Success |
| 1 | Failure: failing gates, a refused transition, an invalid contract, or an unexpected error |
| 2 | Usage error: unknown command or option, a missing required option, a surplus positional, or `--json` on a command without JSON output |

In JSON mode a failure before the result is written as `{ "error": { "_tag", "message", "hint", "exitCode", "causes" } }`. Commands that exit 1 because of failing gates (`check`, `done`, `scope`, `run`, `verify`, `replay`) write their normal result first.

Parsing is strict: unknown options, repeated options and options placed before the command name are usage errors. Options take `--name value` or `--name=value`. List options (`--agents`, `--scope`, `--status`) are comma-separated.

## Shared shapes

A gate result, as `check`, `done` and the task record store it:

```json
{
  "gate": "checks",
  "ok": false,
  "summary": "0 of 1 check passed",
  "details": ["feature should pass but exited with 1"],
  "checks": [
    {
      "name": "feature",
      "command": "ls src/feature.txt",
      "expect": "pass",
      "ok": false,
      "exitCode": 1,
      "timedOut": false,
      "durationMs": 4,
      "outputSha256": "…",
      "outputTail": "ls: src/feature.txt: No such file or directory\n"
    }
  ]
}
```

`gate` is one of `criteria`, `checks`, `invariants`, `scope`, `locked`, `tests-unchanged`, `regression`, `artifact`, `approval`, `review` and `command`.

## Setup

### `ari init [--pack <name>] [--agents <list>] [--git-hooks]` (JSON)

Creates `.ari/config.json` with the default configuration, then creates or updates the managed block between `<!-- ari:begin -->` and `<!-- ari:end -->` in `AGENTS.md`, and installs the requested hooks. The block describes the loop for any agent: `ari next`, work inside the scope, `ari check`, `ari done`, `ari note`, `ari context`, and never editing ari's records.

- `--pack` sets `pack` in the config; an unknown pack fails before anything is written.
- `--agents` installs agent hooks, as `ari hooks install` would; `git` is accepted too. An unknown agent is a usage error and nothing is written.
- `--git-hooks` installs the git hooks.

Text outside the block is kept, line endings follow the file, and a second run changes no byte. A file with a lone or reversed marker fails with exit 1.

```json
{
  "root": "/path/to/repo",
  "config": "created",
  "pack": "basic",
  "agentsMd": { "path": "AGENTS.md", "action": "created" },
  "hooks": [{ "agent": "claude", "file": ".claude/settings.json", "action": "created", "events": ["before-edit", "…"] }]
}
```

`action` is always `created`, `updated` or `unchanged`.

## Tasks

### `ari new <title> [--pack <name>] [--scope <globs>]` (JSON)

Creates `.ari/tasks/<id>.md` from a template, with an id slugged from the title. `--scope` fills the contract's scope.

```json
{ "contractPath": ".ari/tasks/add-the-feature.md", "id": "add-the-feature", "pack": "basic", "status": "draft", "title": "Add the feature" }
```

### `ari list [--status <list>]` (JSON)

Lists tasks sorted by id, and contracts or records that cannot be read. `--status` keeps only `draft`, `ready`, `active`, `blocked` or `done` tasks.

```json
{ "tasks": [{ "id": "…", "pack": "basic", "status": "ready", "title": "…" }], "invalid": [{ "id": "…", "problem": "…", "hint": "…" }] }
```

### `ari show <id>` (JSON)

```json
{ "task": { "contract": { "…": "…" }, "record": { "…": "…" } }, "stage": "implement", "instruction": "…", "active": true }
```

`stage` and `instruction` are `null` unless the task is active or blocked; `active` says whether this worktree holds it.

### `ari ready <id>` (JSON)

Validates a draft's contract, its pack and its dependencies, and marks it ready: `{ "id", "status" }`.

### `ari start <id>` (JSON)

Starts a ready task in this worktree, or adopts an active or blocked task that no worktree holds. Starting needs finished dependencies, no other task in this worktree, no uncommitted changes outside `.ari/` and every lock glob matching a file.

```json
{ "base": "<commit>", "id": "…", "instruction": "…", "stage": "implement" }
```

### `ari next` (JSON)

Prints the one next action. `action` is `continue`, `resolve`, `start`, `fix`, `ready` or `new`.

```json
{ "action": "continue", "task": "…", "stage": "implement", "instruction": "…", "commands": ["ari check", "ari done"] }
```

### `ari check` (JSON)

Evaluates the active task's current stage without recording an attempt. Exits 1 when a gate fails.

```json
{ "task": "…", "stage": "implement", "ok": false, "contractChanged": false, "gates": [] }
```

### `ari done` (JSON)

Evaluates the current stage, records the evidence and advances. When the last stage passes the task is done and the sleep pass runs. On failure it prints every failing gate with the tail of its output and exits 1; when the attempt budget is spent the task becomes blocked, also with exit 1.

```json
{
  "task": "…",
  "outcome": "advanced",
  "stage": "red",
  "attempts": 0,
  "budget": 3,
  "gates": [],
  "next": { "stage": "green", "instruction": "…" },
  "sleep": null
}
```

`outcome` is `advanced`, `done`, `failed` or `blocked`. `sleep` holds the sleep report (see `ari sleep`) when the outcome is `done`.

### `ari amend <id> --reason <text> [--onto <ref>]` (JSON)

Accepts a changed contract: re-freezes its hash, the lock hashes and the current stage's test hashes, and withdraws the stage's approvals. `--onto` moves the base after a rebase or merge. `--reason` is required (exit 2 without it).

```json
{ "base": "<commit>", "id": "…", "reason": "…", "status": "active" }
```

### `ari block <id> --reason <question>` (JSON)

Blocks an active task with a question for a human: `{ "id", "question", "status": "blocked" }`.

### `ari resolve <id> --answer <text>` (JSON)

Answers a blocked task, records the answer as a task note and a `decision` knowledge entry, and resets the attempts: `{ "id", "knowledgeId", "status": "active" }`.

### `ari approve <id>` (JSON)

Records a human approval of the current stage, signed with git `user.name` (exit 1 when it is unset): `{ "by", "id", "stage" }`. Agent hooks refuse this command.

### `ari scope [--staged]` (JSON)

Checks that changed files lie inside the active task's scope; it is the `pre-commit` hook. Without `--staged` it checks every change since the task's base commit; with it, only the staged files. Paths under `.ari/` are never checked. Without an active task it passes unless `requireTask` is true in the config. Exits 1 when it fails.

```json
{ "ok": false, "task": "…", "staged": true, "checked": ["docs/notes.md"], "outside": ["docs/notes.md"], "reason": "1 changed file lies outside the scope of \"…\"" }
```

## Memory

| Command | Result |
| --- | --- |
| `ari context [id] [--budget <tokens>]` | The context pack: `{ task, budget, estimatedTokens, sha256, knowledge, sections, omitted, text }`; text mode prints `text` |
| `ari note <text...> [--global] [--kind <kind>] [--scope <globs>]` | A task note, or with `--global` a knowledge entry of kind `fact` (default), `decision`, `constraint`, `pattern` or `gotcha` |
| `ari knowledge list [--all]` | Active knowledge entries; `--all` adds archived ones |
| `ari knowledge search <query...> [--all]` | Entries ranked with BM25 |
| `ari knowledge show <id>` | One entry and how many done tasks used it |
| `ari knowledge archive <id> [--force]` | Archives an entry; `constraint` and `decision` entries need `--force` |
| `ari sleep [--apply <file>] [--force]` | Runs the deterministic consolidation pass: `{ pruned, archived, activeBytes, maxBytes, candidates }`; `--apply` applies an agent's validated proposal |
| `ari replay [--since <ref>]` | Re-runs the checks of done tasks whose scope changed since `<ref>` (default `HEAD~1`); exits 1 when a task regressed |
| `ari verify [--base <ref>] [--all]` | Re-evaluates the reproducible gates of done tasks against their evidence; exits 1 when a task fails. `--base` is the CI mode |

## Integrations

### `ari hooks install --agent <name>` (JSON)

Installs hooks into a project-scope settings file, merging with what is there: existing keys and other hooks stay, earlier ari entries are replaced in place, and a second run reports `unchanged` and changes no byte. A file that is not a JSON object is refused. `--agent` is required.

```json
{ "agent": "claude", "file": ".claude/settings.json", "action": "updated", "events": ["before-edit", "before-shell", "after-tool", "stop", "pre-compact", "session-start"] }
```

Every hook runs `ari hook <agent> <event>`, so `ari` must be on the agent's `PATH`. Agents ask you to trust new project hooks: Codex CLI and Gemini CLI skip them until you do.

| Agent | Support | File | ari event: agent event (matcher) |
| --- | --- | --- | --- |
| `claude` (Claude Code) | verified | `.claude/settings.json` | before-edit: `PreToolUse` (`Edit\|Write`); before-shell: `PreToolUse` (`Bash\|PowerShell`); after-tool: `PostToolUse` (`Edit\|Write\|Bash\|PowerShell`); stop: `Stop`; pre-compact: `PreCompact` (`manual\|auto`); session-start: `SessionStart` (`startup\|resume\|clear\|compact`) |
| `codex` (Codex CLI) | verified | `.codex/hooks.json` | before-edit: `PreToolUse` (`^apply_patch$`); before-shell: `PreToolUse` (`^Bash$`); after-tool: `PostToolUse` (`^(Bash\|apply_patch)$`); stop: `Stop`; pre-compact: `PreCompact` (`manual\|auto`); session-start: `SessionStart` (`startup\|resume\|clear\|compact`) |
| `gemini` (Gemini CLI) | verified | `.gemini/settings.json` | before-edit: `BeforeTool` (`write_file\|replace`); before-shell: `BeforeTool` (`run_shell_command`); after-tool: `AfterTool` (`write_file\|replace\|run_shell_command`); stop: `AfterAgent`; pre-compact: `PreCompress`; session-start: `SessionStart` |
| `cursor` (Cursor) | partial | `.cursor/hooks.json` | before-shell: `beforeShellExecution`; after-tool: `afterFileEdit`; stop: `stop`; pre-compact: `preCompact`; session-start: `sessionStart` |
| `copilot` (GitHub Copilot CLI) | partial | `.github/hooks/ari.json` | before-shell: `preToolUse` (`bash\|powershell`); stop: `agentStop`; pre-compact: `preCompact`; session-start: `sessionStart` |
| `git` | | `.git/hooks/` | `pre-commit` runs `ari scope --staged`; `pre-push` runs `ari verify` |

Partial support means ari implements only what the agent documents precisely:

- Cursor documents no field names for its `Write` tool's input, so ari has no `before-edit` adapter for it; edits are journalled after the fact through `afterFileEdit`. Its `preCompact` cannot block, which ari never needs.
- GitHub Copilot CLI documents no argument names for its `create` and `edit` tools and no `postToolUse` payload, so ari has no `before-edit` or `after-tool` adapter for it. Its `preToolUse` hooks fail closed, so ari always answers them explicitly.
- Cursor and GitHub Copilot CLI also load Claude Code hooks from `.claude/settings.json`. Install one of them or Claude Code, not both, or every hook runs twice.
- OpenCode and Amp hooks are in-process plugins only; `ari hooks install` refuses them. Use the `AGENTS.md` block, git hooks and CI.

`ari hooks install --agent git` writes `pre-commit` and `pre-push` (marked `# ari:managed`) only when neither exists unmanaged. It refuses, with exit 1 and the lines to add yourself, when lefthook, husky or `core.hooksPath` manages hooks.

```json
{ "agent": "git", "files": [{ "hook": "pre-commit", "path": ".git/hooks/pre-commit", "action": "created" }, { "hook": "pre-push", "path": ".git/hooks/pre-push", "action": "created" }] }
```

### `ari hooks list` (JSON)

```json
{ "agents": [{ "agent": "claude", "label": "Claude Code", "support": "verified", "file": ".claude/settings.json", "events": ["…"], "installed": true }] }
```

### `ari hook <agent> <event>`

Called by an agent: reads the agent's JSON payload on stdin, normalises it into one of six events and prints the decision in the agent's own format. It has no `--json` mode. An unknown agent or event, or an event the agent's adapter lacks, is a usage error (exit 2); a payload that is not a JSON object exits 1.

| Event | Decision |
| --- | --- |
| `before-edit` | Deny a path outside the active task's scope, inside its `lock`, or under `.ari/` other than task contracts (`.ari/tasks/*.md`) and designs (`.ari/designs/**`). Paths resolve against the payload's `cwd`; paths outside the repository are allowed |
| `before-shell` | Deny a command that runs `ari approve` or `git commit --no-verify` (also `-n` and abbreviations), including inside `sh -c`, `bash -c`, `eval`, a script fed to a shell as a here-document, or a command substitution; a command name that comes from a substitution or a variable counts as `ari` and `git`; otherwise allow |
| `after-tool` | Append an `edit`, `shell` or `tool` event to the task's journal; never blocks |
| `stop` | Block while the current tree differs from the tree of the task's last passing evidence, telling the agent to run `ari check` and `ari done`; never block twice in a row for the same tree |
| `pre-compact` | Run the sleep pass |
| `session-start` | Give the agent the task's context pack |

Without an active task every event allows, except that edits to ari's records and the two refused commands are always denied. When ari itself fails (a damaged record, for example) the hook allows and writes a warning to stderr: authority stays with git hooks and CI.

| Agent | Deny | Block at stop | Context |
| --- | --- | --- | --- |
| Claude Code, Codex CLI | `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"…"}}` | `{"decision":"block","reason":"…"}` | plain text |
| Gemini CLI | `{"decision":"deny","reason":"…"}` | `{"decision":"deny","reason":"…"}` | `{"hookSpecificOutput":{"additionalContext":"…"}}` |
| Cursor | `{"permission":"deny","user_message":"…","agent_message":"…"}` | `{"followup_message":"…"}` | `{"additional_context":"…"}` |
| GitHub Copilot CLI | `{"permissionDecision":"deny","permissionDecisionReason":"…"}` | `{"decision":"block","reason":"…"}` | `{"additionalContext":"…"}` |

An allow prints nothing, except `{}` for a Codex CLI or Cursor stop and other Cursor events, `{"permission":"allow"}` for Cursor's shell hook and `{"permissionDecision":"allow"}` for Copilot's tool hook. Every decision exits 0.

### `ari run --agent <name> [--task <id>]` (JSON)

Drives a task headlessly. It starts the task when needed (the given ready task, else the active one, else the next startable one), runs the agent with the context pack, the current instruction and, after a failure, the failing gates, waits for it to exit, runs `ari done`, and repeats until the task is done or blocked. The attempt budget bounds the failures. Exits 1 unless the task is done. In JSON mode the agent's stdout goes to stderr.

The command comes from `.ari/config.json`; ari replaces `{prompt}` in each argument and never adds permission-bypass flags. Choose the least privilege the agent needs, for example:

```json
{
  "agents": {
    "claude": { "command": ["claude", "-p", "{prompt}", "--permission-mode", "acceptEdits"] },
    "codex": { "command": ["codex", "exec", "--sandbox", "workspace-write", "{prompt}"] },
    "gemini": { "command": ["gemini", "--approval-mode", "auto_edit", "-p", "{prompt}"] }
  }
}
```

```json
{ "task": "…", "agent": "claude", "outcome": "done", "turns": [{ "stage": "implement", "agentExitCode": 0, "outcome": "done", "failing": [] }] }
```
