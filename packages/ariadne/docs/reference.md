# Command reference

[Ariadne](../README.md) / Command reference

Every command runs inside a git working tree and finds the repository root itself. Commands other than `init`, `install`, `uninstall`, `doctor`, `hooks`, `hook`, `mcp`, `skills` and `agents detect` need `.ari/` (run `ari install` or `ari init` first). `ari agents detect`, `ari doctor`, `ari uninstall --scope user`, and `install` and `uninstall` of `ari mcp` and `ari skills` with `--scope user`, also work outside a repository.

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
| 129, 130, 143 | Stopped by SIGHUP, SIGINT or SIGTERM; running checks and the agent of `ari run` are stopped with every process of their group, temporary worktrees and indexes are removed, and nothing is recorded |

In JSON mode a failure before the result is written as `{ "error": { "_tag", "message", "hint", "exitCode", "causes" } }`. Commands that exit 1 because of failing gates (`check`, `done`, `scope`, `run`, `verify`, `replay`) write their normal result first.

Parsing is strict: unknown options, repeated options and options placed before the command name are usage errors. Options take `--name value` or `--name=value`. List options (`--agents`, `--mcp`, `--skills`, `--status`, `--agent` of `install`, and `--scope` of `new` and `note`) are comma-separated.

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

### Pack files

A pack is `.ari/packs/<name>.yaml`, or one of the built-in packs (`basic`, `sdlc`, `tdd`, `bugfix`, `spec-driven`, `refactor`, `spike`, `feature`); a project pack with a built-in name replaces it. [The design](design.md#packs) explains the stages.

```yaml
name: lean-feature
description: A short design, then the work
stages:
  - name: design
    instruction: Write .ari/designs/{id}.md, then ask a human to approve it.
    gates:
      - kind: artifact
        path: ".ari/designs/{id}.md"
        minBytes: 200
        sections: [Problem, Decision, Acceptance criteria]
        traceable: true
      - { kind: approval }
```

| Field | Meaning |
| --- | --- |
| `name` | Lower-case words joined by hyphens; the file name must match |
| `description` | Optional text for `ari install` and `ari init` |
| `stages[].name`, `stages[].instruction` | The stage name, and what `ari next` prints (`{id}` becomes the task id) |
| `stages[].gates[]` | At least one gate, run in this order. `kind` is a gate kind from [Shared shapes](#shared-shapes); any other key must belong to that kind |
| `kind: checks` | `select` is `all` (default), `criteria`, `expect:pass`, `expect:fail` or `expect:regression`; `expect` is `pass` (default) or `fail` |
| `kind: command` | `run`, the command, which needs the [trust](#trust) of the machine |
| `kind: artifact` | `path` (required, relative to the root, `{id}` becomes the task id), `minBytes` (default 200), `sections` and `traceable` |
| `artifact.sections` | Level-2 headings that the Markdown file must contain once each, with a body (HTML comments and whitespace do not count, and a body that still holds the template placeholder is empty). Every missing or empty section is reported by name in one gate result. Absent by default, and then `ari new` writes no template |
| `artifact.traceable` | `true` makes the ids listed as `- AC-1: text` under `Acceptance criteria` exactly the ids of the contract's criteria. It needs `Acceptance criteria` in `sections`. `false` is the same as leaving it out |

A stage with `tests-unchanged` must also have `scope`. Leaving `sections` and `traceable` out keeps a pack's gates hash, so an existing task never needs an amendment because ari learned these fields.

## Setup

### `ari install [--agent <list>] [--hooks] [--mcp] [--skills] [--git-hooks] [--scope project|user] [--init] [--pack <name>] [--task-agent <name> --review-agent <name>] [--task-model <model>] [--review-model <model>] [--dry-run] [--check] [--yes]` (JSON)

Sets up ari in one step: the configuration, the `AGENTS.md` block, agent hooks, the MCP server, the skills, git hooks and agent routing. It calls the same installers as `ari init`, `ari hooks install`, `ari mcp install`, `ari skills install` and `ari agents add`, so they keep their receipts, the uninstall commands still give files back byte for byte, and a second run reports `unchanged` and changes no byte.

In a terminal it is guided. It first shows the repository, the ari version, whether `.ari/` is set up, each agent's binary on `PATH` with its version, and which hooks, MCP servers, skills and git hooks are already installed (read by the same code as the `list` commands). When everything is current and no flag was given, it says so and exits 0 without asking. Otherwise it asks, in order, and a flag answers its step instead:

1. Set up `.ari/config.json` and the `AGENTS.md` block, and the default pack, when the configuration is missing (`--init`, `--pack`).
2. The agents, with those found on `PATH` or already set up pre-selected (`--agent`).
3. The scope, only when a chosen agent supports the user scope (`--scope`).
4. What to install. Missing and outdated targets are pre-selected; a target the agent does not support is not offered, and the plan lists it as skipped with the reason (`--hooks`, `--mcp`, `--skills`, `--git-hooks`). A skills target is one row for each agent that covers every skill the agent gets (seven for Claude Code, six for the others), and its hint says how many; it is outdated until every skill is current, so an installation that has only `ariadne` is offered the others.
5. Routing, only when at least two agents are configured or chosen and a configuration exists: whether tasks and reviews run on different agents or models, then the task agent, the review agent and an optional model for each (empty means the agent CLI's default) (`--task-agent`, `--review-agent`, `--task-model`, `--review-model`).

It then shows the plan (every file with `create`, `update` or `unchanged`, and the routing), asks once, writes with a result line per target, runs the self-check and prints the next commands, then what it changed with the command that undoes each part ("To undo") and the commands that lead back to your tasks ("To get back to your tasks"). Escape or Ctrl-C at any question prints `Cancelled, nothing changed` and exits 0 without writing.

Before you choose, it warns about:

- an agent whose binary is not on `PATH` (its files are still written);
- lefthook, husky or `core.hooksPath` managing the git hooks, with the exact lines to add; continuing skips the git hooks;
- Cursor or GitHub Copilot CLI hooks next to Claude Code's, which would run every ari hook twice;
- a Gemini CLI or Cursor skill next to the copy they already read from `.agents/skills` or `.claude/skills`;
- Claude Code in the user scope: Claude Code keeps user-scope MCP servers itself, so run `claude mcp add --scope user ari -- ari mcp serve`.

Without a terminal, with `--json` or with `--yes` it asks nothing. It then needs `--init` when the configuration is missing, `--agent` unless `--yes` is given or only `--git-hooks` is asked for, and a kind flag unless `--yes` is given; anything missing is a usage error (exit 2) that names every missing flag.

| Option | Meaning |
| --- | --- |
| `--agent <list>` | Agents to set up: `claude`, `codex`, `gemini`, `cursor`, `copilot` |
| `--hooks`, `--mcp`, `--skills`, `--git-hooks` | Install exactly these kinds for the chosen agents. Duplicates are warned about, not removed |
| `--scope project\|user` | Where MCP servers and skills go (default `project`); hooks are always per repository |
| `--init` | Create `.ari/config.json` and the `AGENTS.md` block when they are missing |
| `--pack <name>` | The default pack for a new configuration; implies `--init` |
| `--task-agent`, `--review-agent` | Set `routing.default` and `review.agent`, adding a preset to `agents` when needed. Given together; each names a configured agent or a preset (`claude`, `codex`, `gemini`) |
| `--task-model`, `--review-model` | The model for each; without one the agent CLI's default is used |
| `--dry-run`, `-d` | Show the plan and write nothing |
| `--check` | For CI: plan as `--dry-run` does, write nothing, run the self-check, and exit 1 unless the setup is current and every check passes |
| `--yes`, `-y` | Accept the recommended defaults without asking |

`--yes` without kind flags means: the agents found on `PATH` or already set up (unless `--agent` names them), every target they support in the chosen scope, except a copy another chosen agent already covers (Cursor's and Copilot's hooks next to Claude Code's, Gemini CLI's and Cursor's skills next to the copies they read), and no routing unless the routing flags are given. Skipped targets are reported with the reason.

The agents that the routing adds are the presets' commands, so when the configuration was trusted, or started no command, before the write, `ari install` records [trust](#trust) in the configuration it wrote; it records nothing for a configuration whose commands came from elsewhere.

Targets run in a fixed order: configuration, `AGENTS.md`, hooks, MCP servers, skills, git hooks, routing. ari first works out every change in memory; if any target would fail (an `ari` server that ari did not write, an invalid configuration), nothing is written, that row is `failed` and the rest `pending`, and it exits 1. If a write fails, it stops: finished targets stay, the failing one is `failed` with a `reason` and a `hint`, the rest are `pending`, and it exits 1 without rolling back; running it again finishes the job.

`--check` takes the same flags as `--dry-run` and has the same rules without a terminal (a missing flag is a usage error, exit 2). It never asks to write. It runs the self-check below on the targets that are already current and prints one line per check, as [`ari doctor`](#ari-doctor-json) does. It exits 1 when any file would change, and then the `install plan` line names the command that brings the setup up to date, built from your flags (`ari install --init --agent claude,codex --yes`); it also exits 1 when any check fails. It exits 0 only when nothing would change and every check passes, so `ari install --agent claude,codex --yes --check` is the line for a pipeline.

After writing, and when nothing needed writing, it checks the result: `ari` must be on `PATH`, `ari mcp serve` must answer `initialize` and `tools/list` within five seconds when an MCP server is installed, and each installed file is read back. A failed check exits 1 with the file, the cause and a hint.

```json
{
  "root": "/path/to/repo",
  "ok": true,
  "dryRun": false,
  "check": false,
  "upToDate": false,
  "targets": [
    { "kind": "config", "agent": null, "scope": "project", "file": ".ari/config.json", "key": null, "action": "created", "detail": null, "reason": null, "hint": null, "undo": null },
    { "kind": "hooks", "agent": "claude", "scope": "project", "file": ".claude/settings.json", "key": null, "action": "created", "detail": null, "reason": null, "hint": null, "undo": "ari hooks uninstall --agent claude" },
    { "kind": "hooks", "agent": "cursor", "scope": "project", "file": ".cursor/hooks.json", "key": null, "action": "skipped", "detail": null, "reason": "Cursor runs Claude Code's hooks from .claude/settings.json", "hint": null, "undo": null },
    { "kind": "mcp", "agent": "copilot", "scope": "project", "file": null, "key": null, "action": "skipped", "detail": null, "reason": "ari has no MCP server integration for GitHub Copilot CLI", "hint": null, "undo": null },
    { "kind": "git", "agent": null, "scope": "project", "file": ".git/hooks/pre-commit", "key": null, "action": "unchanged", "detail": null, "reason": null, "hint": null, "undo": "ari hooks uninstall --agent git" },
    { "kind": "routing", "agent": "codex", "scope": "project", "file": ".ari/config.json", "key": "review.agent", "action": "created", "detail": "reviews: codex (gpt-5.5)", "reason": null, "hint": null, "undo": null }
  ],
  "routing": { "task": { "agent": "claude", "model": null }, "review": { "agent": "codex", "model": "gpt-5.5" } },
  "warnings": [
    { "code": "agent-not-found", "message": "Cursor was not found on PATH (looked for cursor-agent, cursor)", "fix": "ari writes its files anyway; they take effect once Cursor is installed" }
  ],
  "checks": [
    { "name": "ari mcp serve", "ok": true, "detail": "answers, with 15 tools", "hint": null },
    { "name": "claude hooks", "ok": true, "detail": ".claude/settings.json", "hint": null }
  ],
  "next": ["ari setup", "ari new \"Describe the first task\"", "ari next"],
  "resume": ["ari next", "ari list", "ari context"]
}
```

- `kind` is `config`, `hooks`, `mcp`, `skill`, `git` or `routing`; routing rows name the configuration `key` they set and describe it in `detail`. A `skill` row covers every skill: its `file` is the agent's skills directory (`.claude/skills`), and its action is `created` when every skill was new, `unchanged` when none changed and `updated` otherwise.
- `action` is `created`, `updated` or `unchanged`; `skipped` with a `reason`; `failed` with a `reason` and a `hint`; or `pending` for a target that did not run. With `--dry-run` the actions are what a real run would do.
- `warnings[].code` is `agent-not-found`, `git-hooks-managed`, `hooks-twice`, `skill-twice`, `claude-user-mcp` or `target-blocked`.
- `upToDate` is true when nothing needed writing; `ok` is false when a target failed or a check did not pass. `check` is true under `--check`, which sets `dryRun` as well.
- `undo` is the command that reverses that row, and `null` for the configuration, the `AGENTS.md` block and routing rows, and for a row that is not installed: `skipped`, `failed` and `pending` rows, and with `--dry-run` or `--check` a row that would be created or updated. A user-scope row ends in `--scope user`. `ari uninstall` reverses all of them at once.
- `next` starts with `ari setup` when the run wrote the Claude Code skills or found them current (not with `--dry-run`, and not for agents other than Claude Code), then `ari new "Describe the first task"` and `ari next`.
- `resume` lists the commands that lead back to work, from what is there, and is empty with `--dry-run`, `--check` and after a failure: `ari next`; `ari list` once the repository has a task; `ari context` while a task is active in this worktree; `ari start <id>` for each of at most three tasks that are active or blocked but that no worktree holds (the pointer was lost or the worktree was removed); `ari sleep` when [sleep is due](#sleep), and `ari sleep --undo` when a consolidation can still be undone.

### `ari uninstall [--agent <list>] [--hooks] [--mcp] [--skills] [--git-hooks] [--scope project|user] [--dry-run] [--yes]` (JSON)

The mirror of `ari install`. It removes what install put in place, newest layer first: git hooks, skills, MCP servers, then agent hooks. It calls the per-layer uninstallers, so the promise of `ari hooks uninstall`, `ari mcp uninstall` and `ari skills uninstall` holds: a file that ari edited comes back from its receipt byte for byte, a file that ari created is removed, and a file that was edited after the install loses only ari's entries and keeps the edit. A receipt for a file that holds no ari entry any more is dropped too.

What it takes. Without flags, everything that carries ari's marks in the scope: for each agent its hooks, MCP server and skill, and the two git hooks. `--agent <list>` limits it to those agents and leaves the git hooks alone unless `--git-hooks` is given too; an agent that you name is listed for every kind it supports, as `unchanged` where nothing is installed. `--hooks`, `--mcp`, `--skills` and `--git-hooks` choose kinds. `--scope user` covers the MCP servers and skills in your home directory, works outside a repository and refuses `--hooks` and `--git-hooks`, which belong to a repository. Claude Code's user-scope MCP server is `skipped`, with its own command `claude mcp remove --scope user ari` as the hint, as install skips it and names `claude mcp add`.

What it keeps, and says so: `.ari/` (tasks, knowledge, configuration and routing, packs), the `AGENTS.md` block, the state under the git directory (journals, the active-task pointer, the sleep ledger and the snapshots) and the trust record. The `kept` list in the output gives the manual way to remove each.

In a terminal it shows the plan and asks once (`Remove these?`); Escape or Ctrl-C prints `Cancelled, nothing changed` and exits 0. `--yes` asks nothing, and so does a repository where nothing is installed. Without a terminal, or with `--json`, it needs `--yes` or `--dry-run`; otherwise it is a usage error (exit 2). `--dry-run` writes nothing and reports the rows that a real run would give, also where a hooks file and an MCP file share a path (Gemini CLI's `.gemini/settings.json`).

A target that fails (a settings file that is not valid JSON, one that cannot be read) is reported as `failed` with a `reason` and a `hint`; the other targets are still removed, and the exit code is 1.

```json
{
  "root": "/path/to/repo",
  "scope": "project",
  "dryRun": false,
  "ok": true,
  "targets": [
    { "kind": "git", "agent": null, "scope": "project", "file": ".git/hooks/pre-commit", "action": "removed", "detail": null, "reason": null, "hint": null },
    { "kind": "mcp", "agent": "claude", "scope": "project", "file": ".mcp.json", "action": "restored", "detail": "as it was before the install, byte for byte", "reason": null, "hint": null },
    { "kind": "hooks", "agent": "claude", "scope": "project", "file": ".claude/settings.json", "action": "restored", "detail": "only ari's entries: the file changed after the install, so your edits stay", "reason": null, "hint": null }
  ],
  "kept": [
    { "what": "The ari block in AGENTS.md", "how": "Delete the lines from <!-- ari:begin --> to <!-- ari:end --> by hand" }
  ]
}
```

- `action` is `removed` (the file is gone), `restored` (the file is back, from the receipt or without ari's entries, as `detail` says), `unchanged`, `skipped` with a `reason`, or `failed` with a `reason` and a `hint`. `root` is `null` for `--scope user`.
- Exits 0 when no row failed, 1 when one did, and 2 for a usage error.

An agent cannot run it: the `before-shell` hook denies `ari uninstall` and `ari hooks uninstall`, and `ari mcp serve` has no tool for either.

### `ari doctor` (JSON)

Reads the setup and writes nothing, not even the receipts or the temporary files that other commands make. It answers one line per check, built from the same detection and self-check as `ari install`, so the two cannot disagree. The status is `ok`, `warn` or `fail`; every `warn` and `fail` names the command that fixes it in `hint`, or, where the fix is a hand edit, the file and the `ari doctor` command that checks again.

| Check | What it looks at |
| --- | --- |
| `ari on PATH`, `git on PATH` | The binaries that hooks and agents start; a different `ari` version on `PATH` warns |
| `configuration` | `.ari/config.json` exists and is valid |
| `trust` | The [trust](#trust) state of the configuration; untrusted or changed warns with `ari trust` |
| `AGENTS.md block` | The managed block is there |
| `<agent> hooks`, `<agent> MCP server`, `<agent> skill`, `git hooks` | Each installed file against what this ari would write now; an outdated one warns with its install command, a file that is not valid JSON or cannot be read fails; an agent with nothing installed warns with `ari install`. The `<agent> skill` row covers every skill the agent gets (seven for Claude Code, six for the others): it names each one that is missing or outdated, and an installation that has only `ariadne`, or a Claude Code installation from before `ariadne-setup`, warns with `ari skills install --agent <agent>`. A skill file that ari did not write fails the row, with the advice to move it |
| `ari mcp serve` | The server answers `initialize` and `tools/list` |
| `receipts` | Each receipt against its file: a receipt for entries that are gone, or a store that cannot be read, warns; a file edited since the install is fine, as uninstall keeps the edit |
| `agent binaries` | The binary of every configured agent: missing warns, and fails when the routing or `review.agent` uses it |
| `active task`, `tasks`, `task <id>` | The pointer of this worktree, and every contract and record |
| `knowledge size`, `sleep` | Active knowledge against `maxBytes`, and whether [sleep is due](#sleep) |
| `snapshots` | Every [snapshot](#snapshots) entry can be read and matches its hashes, and the directory can be written; a damaged entry or a read-only directory warns with the command that fixes it. Doctor only reads, so it asks the file system whether the directory is writable and creates none |
| `temporary files` | An `ari-base-*` worktree or an `ari-index-<tag>-*` directory of this repository that is older than an hour, which a killed run leaves behind. It is only reported, with the command that removes it (for the copy of a killed review, which is a repository of its own, `rm -r` and then `git worktree prune`); `<tag>` is the first 12 hex digits of the SHA-256 of the repository's real path, so another repository's leftovers are not yours |

Outside a repository it checks `ari`, `git`, the user-scope MCP servers and skills, the receipts under `~/.ari/receipts` and `ari mcp serve`, and lists what it skipped in `skipped`, with the reason. Where the configuration is missing or invalid, the checks that need it are skipped the same way.

```json
{
  "root": "/path/to/repo",
  "version": "0.3.0",
  "ok": false,
  "summary": { "ok": 18, "warn": 1, "fail": 1 },
  "checks": [
    { "name": "ari on PATH", "status": "ok", "detail": "/usr/local/bin/ari (Ariadne 0.3.0)", "hint": null },
    { "name": "git hooks", "status": "warn", "detail": "not installed: commits and pushes are not checked against the task's scope", "hint": "ari hooks install --agent git" },
    { "name": "claude hooks", "status": "fail", "detail": ".claude/settings.json is not valid JSON (Unexpected EOF)", "hint": "Make .claude/settings.json a valid, readable file by hand, then run 'ari doctor' again" }
  ],
  "skipped": []
}
```

Exits 0 when no check failed, also with warnings, and 1 when one did.

### `ari init [--pack <name>] [--agents <list>] [--git-hooks] [--mcp <list>] [--skills <list>]` (JSON)

Creates `.ari/config.json` with the default configuration, then creates or updates the managed block between `<!-- ari:begin -->` and `<!-- ari:end -->` in `AGENTS.md`, and installs the requested hooks. The block describes the loop for any agent: `ari next`, work inside the scope, `ari check`, `ari done`, `ari note`, `ari context`, and never editing ari's records. It tells the agent to remove the worktree and branch it created, local branches included, when its work is finished. It also says that a pack with a design stage starts with the design, which a person approves after `ari snapshot`, and where the skills live. A block of an older ari is rewritten to the current text, and `ari doctor` and `ari install --check` flag it until then.

- `--pack` sets `pack` in the config; an unknown pack fails before anything is written.
- `--agents` installs agent hooks, as `ari hooks install` would; `git` is accepted too. An unknown agent is a usage error and nothing is written.
- `--git-hooks` installs the git hooks.
- `--mcp` registers ari's MCP server with each agent in the project scope, as `ari mcp install` would.
- `--skills` installs the ariadne skills for each agent in the project scope (six, and a seventh for Claude Code), as `ari skills install` would. A `SKILL.md` that ari did not write stops it after the others are written.

Every agent name is checked before anything is written. The default configuration starts no command, so it needs no [trust](#trust); an existing configuration keeps the trust it had. Text outside the block is kept, line endings follow the file, and a second run changes no byte. A file with a lone or reversed marker fails with exit 1.

```json
{
  "root": "/path/to/repo",
  "config": "created",
  "pack": "basic",
  "agentsMd": { "path": "AGENTS.md", "action": "created" },
  "hooks": [{ "agent": "claude", "file": ".claude/settings.json", "action": "created", "events": ["before-edit", "…"] }],
  "mcp": [{ "agent": "claude", "scope": "project", "file": ".mcp.json", "action": "created", "server": "ari" }],
  "skills": [
    { "agent": "claude", "file": ".claude/skills/ariadne/SKILL.md", "scope": "project", "skill": "ariadne", "action": "created" },
    { "agent": "claude", "file": ".claude/skills/ariadne-design/SKILL.md", "scope": "project", "skill": "ariadne-design", "action": "created" }
  ]
}
```

`skills` has one entry for each agent and skill (seven entries for `claude`, six for each other agent; the example shows two). `action` is always `created`, `updated` or `unchanged`. In text mode the closing `Next:` line names `ari setup` first when a skill for Claude Code was written or was already current.

### `ari setup`

Starts Claude Code on `/ariadne-setup`, the [person-only skill](#ari-skills-install---agent-name---skill-list---scope-projectuser-json) that interviews you about the repository and proposes the keys that ari cannot derive: `testGlobs`, `regression.setup` and `checkTimeoutSeconds`, a default pack, notes, and at most two project skills. You edit `.ari/config.json` and run `ari trust` yourself. `ari install` writes the files; `ari setup` is the conversation that follows it, and it needs the Claude Code skill that `ari install` or `ari skills install` wrote. A person starts it: the command needs a terminal on stdin and stdout, takes no arguments, has no `--json`, and no MCP tool starts it (a test pins that). The `before-shell` hook denies `ari setup` to an agent in a repository that has the hooks. It is for repositories that you already trust.

It refuses, in this order, before it starts anything:

| Order | Refusal | Exit |
| --- | --- | --- |
| 1 | stdin or stdout is not a terminal (a pipe, `< /dev/null`, a script) | 2 |
| 2 | Not in a git working tree; `.ari/config.json` is missing, or is not valid | 1 |
| 3 | `CLAUDE_CODE_SIMPLE`, `CLAUDE_CODE_SAFE_MODE` or `CLAUDE_CODE_RESTRICTED` reads as on (`1`, `true`, `yes` or `on`, in any case, surrounding spaces ignored): Claude Code then hides every skill | 1 |
| 4 | `ari` is in no absolute entry of `PATH`. An `ari` of another version only warns | 1 |
| 5 | `claude` is in no absolute entry of `PATH`, or its real path is inside the repository | 1 |
| 6 | The `ariadne-setup` skill that Claude Code would run is not byte for byte the one that this ari installs: Claude Code reads `$CLAUDE_CONFIG_DIR/skills` (`~/.claude/skills` when the variable is unset or empty) before `<repository>/.claude/skills`, and the first copy decides. The message names the file, and the hint depends on it: `ari skills install --agent claude --skill ariadne-setup` for the project copy, the same with `--scope user` for `~/.claude/skills`, and "move or remove it" for a copy under `CLAUDE_CONFIG_DIR`, where no ari command writes. A linked worktree without its own `.claude/skills` is refused too, because Claude Code may then load the main checkout's copy, which ari cannot check | 1 |

ari looks `ari` and `claude` up only through the absolute entries of `PATH`, and runs `ari --version` the same way, because a relative entry (or an empty one) is a directory that the repository can fill. The session gets the environment of the command minus `ARI_TRUST_CONFIG`, and a `PATH` of the absolute entries only; the stderr notice says how many entries it dropped.

The argv is fixed in `src/services/setup/settings.ts` (`setupArgv`) and never comes from `.ari/config.json`:

```
claude --permission-mode default --strict-mcp-config --settings <JSON> -- /ariadne-setup
```

`--permission-mode default` pins manual mode, because Claude Code starts in auto mode otherwise. `--strict-mcp-config` keeps the repository's `.mcp.json` servers out. The settings JSON, which sits before `--` so that it cannot swallow the prompt, has these keys and nothing else:

| Key | Value | Why |
| --- | --- | --- |
| `env.ARI_TRUST_CONFIG` | `""` | A project's `.claude/settings.json` can set `env`; the empty value overrides it, and only exactly `1` trusts |
| `permissions.deny` | `Read(**/.env)`, `Read(**/.env.*)`, `Read(**/*.pem)`, `Read(**/*.key)` | Keeps env and key files out of the model's context, also through `cat` |
| | `Edit(.ari/**)`, `Edit(.claude/settings.json)`, `Edit(.claude/settings.local.json)`, `Edit(.mcp.json)` | Only you edit `.ari/`; a session approval of `.claude/` edits does not reach the settings |
| | `Bash(<program> <command>:*)` for each of `ari`, `ari --json`, `ari -j`, `ariadne`, `ariadne --json` and `ariadne -j`, and each `<command>` of `approve`, `amend`, `resolve`, `trust` and `snapshot restore` (30 rules, built from one constant in `settings.ts`) | The people-only commands, also under the second bin name and with a global option before the command name |
| `permissions.ask` | `Edit(.agents/skills/**)` | An allow rule of yours does not skip the prompt for a project skill; Claude Code applies an `Edit` rule to every tool that edits files, and warns about a `Write` rule with a path |

The rules are best effort. A deny rule outranks an allow rule for a command that it matches, but Claude Code matches the command text as written, so a spelling that the 30 rules do not name (an absolute path to the program, `bunx @r5n/ariadne`, `sh -c "ari trust"`) is not denied by them; a repository that has ari's hooks also has the `before-shell` hook, which looks for those words anywhere in the command, and Claude Code still prompts for a Bash command that no allow rule of yours covers. The launcher cannot stop what Claude Code itself runs once you trust the folder (the project's hooks, `env` in its settings and `apiKeyHelper`).

Before the session it writes a notice of six lines to stderr: manual permission mode; use only for a repository that you already trust; the folder trust dialog defaults to `No, exit`; the session runs the repository's install and test code with your environment and sends repository text and command output to the model provider; run `ari doctor` if `/ariadne-setup` is reported unknown; ari lists what changed on exit. Warnings come first, each on a `warning:` line: ari's Claude Code hooks are not installed (or `.claude/settings.json` cannot be read), a `CLAUDE.md`, `.claude/CLAUDE.md` or `CLAUDE.local.md` that does not import `AGENTS.md` (Claude Code then skips `AGENTS.md` and ari's block, which a link to it or an `@AGENTS.md` line, also through further imports, avoids), another `ari` version, and the dropped `PATH` entries.

The session inherits stdin, stdout and stderr and is not detached. Until Claude Code starts, a Ctrl-C ends ari at once with exit 130 and no report, because nothing has run in the repository yet. From then on ari ignores SIGINT while it waits (Claude Code handles its own), forwards SIGTERM and SIGHUP to it, and exits with its code: `128` plus the signal number when a signal ended it. Nothing is locked or timed, and ari never calls `process.exit` itself.

When the session ends it prints a report to stdout (plain text only), comparing the files that it hashed before and after, with no model involved:

```
Claude Code exited with code 0
changed .ari/config.json
added .claude/skills/project-verify/SKILL.md (git-ignored)
note: .claude/skills/project-verify/SKILL.md has front matter keys beyond name and description: allowed-tools; Claude Code may act on them without asking
warning: The commands in .ari/ are not trusted yet: run 'ari trust' to read them and decide
Review what changed and commit it: 'ari start' refuses a dirty working tree
```

- It compares these places, which is also the order of the rows and of the limits below: `hooks`, `config` and `info` of the common git directory (shown as `.git/hooks`, `.git/config` and `.git/info`; when `core.hooksPath` names another directory, that one too, under its own name), `.claude/settings.json`, `.claude/settings.local.json`, `.mcp.json`, `.claude/skills`, `.agents/skills`, `.claude/commands`, `.claude/agents`, `.claude/rules`, `.claude/CLAUDE.md`, `AGENTS.md`, `CLAUDE.md`, `CLAUDE.local.md` and `.ari/`, as `added`, `changed` or `removed`. A file counts as changed when its content or its mode changes, so a hook that becomes executable is listed.
- A symbolic link whose target is inside the repository (the working tree and the common git directory) is followed to a depth of five, and what lies behind it is listed under the link's own name; this includes a `.claude` or `.agents` that is a link, whose retargeting is a row of its own. A link whose target leaves the repository, or leads back to itself, is not followed: it gets a `note:` and a place in the `not compared` lines, so the report cannot say that nothing changed. Nothing is read through a link outside the repository, and neither are the settings files and `CLAUDE.md` imports that `ari setup` reads itself (regular files of at most 4 MiB inside the repository only).
- Each watched place has its own budget of 2000 paths and 32 MiB, and a directory that is over budget counts as one path. When a budget runs out, or a path could not be read before and after the session, or a git question failed, the report says `N paths were not compared` and `not compared in: <place> (<count>)` for the places, and never that nothing changed. It lists at most 50 rows for each watched place and ends the rest in `and N more changes under <place>`; the order above puts the git directory and the settings first, so a flood under `.ari/` cannot push a hook out of the list.
- If git cannot be asked after the session (the session left `.git/config` unparsable, for example), the report still lists the rows that it has, adds a `warning: ari could not …` line and does not print `No change`. A session that moved `core.hooksPath` gets `note: git now runs its hooks from <path>, which ari did not compare`.
- `(git-ignored)` marks a file that git ignores (`git check-ignore --no-index`), which `git status` will not show.
- `note:` lines flag a new or changed skill, command (`.claude/commands/**/*.md`) or agent (`.claude/agents/*.md`) whose front matter has a key beyond `name` and `description` (commands also `argument-hint`; agents also `tools`, `model` and `color`; such as `allowed-tools`, which runs tools without asking), whose front matter does not parse, or, for skills and commands, that runs a command as it loads (a `` !`command` `` or a fenced `!` block, wherever on its line the fence starts); a bundled skill that no longer equals what ari installs; and every permission rule that the session added to `.claude/settings.json` or `.claude/settings.local.json`, which outlives the session.
- `warning:` lines say that `.ari/config.json` is not usable, that the commands in `.ari/` are not trusted yet, or that a question to git failed.
- The closing line appears only when something changed; otherwise the report says `No change in …` and names what it compared.
- Every path, key and rule is written with control, format and separator characters as `\uXXXX` escapes, tab and newline included, so a file name cannot fake a row.

## Tasks

### `ari new <title> [--pack <name>] [--scope <globs>]` (JSON)

Creates `.ari/tasks/<id>.md` from a template, with an id slugged from the title and numbered when a task, or a record whose contract is missing, already has it. `--scope` fills the contract's scope.

```json
{ "contractPath": ".ari/tasks/add-the-feature.md", "id": "add-the-feature", "pack": "basic", "status": "draft", "title": "Add the feature" }
```

When the chosen pack has an `artifact` gate with `sections` (the `feature` pack, or a project pack), it also writes the design template to the gate's path, `.ari/designs/<id>.md`, and adds `designs` to the result, one entry for each such gate. A file that exists is never overwritten: its entry says `"created": false`, and the text output says that the existing design was kept. Every other pack prints and returns exactly what is shown above.

```json
{ "contractPath": ".ari/tasks/add-the-feature.md", "designs": [{ "created": true, "path": ".ari/designs/add-the-feature.md" }], "id": "add-the-feature", "pack": "feature", "status": "draft", "title": "Add the feature" }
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

Starts a ready task in this worktree, or adopts an active or blocked task that no worktree holds. Starting needs finished dependencies, no other task in this worktree, no uncommitted changes outside `.ari/` and every lock glob matching a file. Edits that `git update-index --skip-worktree` or `--assume-unchanged` hides count as uncommitted changes, and the hint names them.

```json
{ "base": "<commit>", "id": "…", "instruction": "…", "stage": "implement" }
```

### `ari next` (JSON)

Prints the one next action. `action` is `continue`, `resolve`, `start`, `fix`, `ready` or `new`. It never offers to start a task that cannot start: a contract that cannot, or a held stage that its pack no longer has, is a `fix`.

```json
{ "action": "continue", "task": "…", "stage": "implement", "instruction": "…", "commands": ["ari check", "ari done"] }
```

### `ari check` (JSON)

Evaluates the active task's current stage without recording an attempt. Exits 1 when a gate fails. `contractChanged` and `gatesChanged` say that the contract, or the pack and gate configuration, differ from what was frozen; `ari done` then refuses until `ari amend`.

```json
{ "task": "…", "stage": "implement", "ok": false, "contractChanged": false, "gatesChanged": false, "gates": [] }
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

`outcome` is `advanced`, `done`, `failed` or `blocked`. `sleep` holds the sleep report (see `ari sleep`) when the outcome is `done`. When the outcome is `advanced` and `snapshots.auto` is on, ari saves a [snapshot](#snapshots) of the plan at the new stage and adds `"snapshot": "<id>"` to the result; in every other case the field is absent. A snapshot that cannot be written only prints a warning to stderr.

### `ari amend <id> --reason <text> [--onto <ref>]` (JSON)

Accepts a changed contract or changed gates: re-freezes their hashes, the lock hashes and the current stage's test hashes, and withdraws the stage's approvals. Once stages have passed, another pack must start with the same stages. `--onto` moves the base after a rebase or merge. `--reason` is required (exit 2 without it).

```json
{ "base": "<commit>", "id": "…", "reason": "…", "status": "active" }
```

### `ari block <id> --reason <question>` (JSON)

Blocks an active task with a question for a human: `{ "id", "question", "status": "blocked" }`.

### `ari resolve <id> --answer <text>` (JSON)

Answers a blocked task, records the answer as a task note and a `decision` knowledge entry, and resets the attempts: `{ "id", "knowledgeId", "status": "active" }`.

### `ari approve <id>` (JSON)

Records a human approval of the current stage, signed with git `user.name` (exit 1 when it is unset): `{ "by", "id", "stage" }`, plus `"snapshot"` with the id of the [snapshot](#snapshots) that was saved of the plan, when one was written. It holds for the working tree and the stage's artifacts at that moment, so a later change needs a new approval, also one that a check of the same stage makes; it is refused while the contract or the gates differ from the frozen ones. Agent hooks refuse this command.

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
| `ari knowledge restore <id>` | Gives back an archived entry, byte for byte when the sleep ledger holds its original; refuses an active or unknown entry |
| `ari sleep [--apply <file>] [--force] [--dry-run] [--if-due] [--undo [<id>]]` | Runs the deterministic consolidation pass and logs it in the sleep ledger: `{ pruned, archived, activeBytes, maxBytes, candidates, ledger }`; `--apply` applies an agent's validated proposal after a rehearsal; see [Sleep](#sleep) |
| `ari snapshot [--task <id>] [--reason <text>]` | Saves the contract, stage, design files, notes and context pack of the task (default: the active one) to `<git-path>/ari/snapshots/`; writes nothing and says so when the latest snapshot of the task is the same; see [Snapshots](#snapshots) |
| `ari snapshot list [--task <id>]` | The entries oldest first, and the entries that cannot be read |
| `ari snapshot show <id>` | The plan summary and the saved context pack of an entry; `--json` has the whole entry and whether it is intact |
| `ari snapshot restore <id> [--dry-run]` | Writes the design files of a snapshot back byte for byte and prints its saved context pack; see [Snapshots](#snapshots) |
| `ari replay [--since <ref>]` | Re-runs the checks of done tasks whose scope changed since `<ref>` (default `HEAD~1`), with the expectations of their final evidence; exits 1 when a task regressed |
| `ari verify [--base <ref>] [--all]` | Re-evaluates the reproducible gates of done tasks against their evidence, and checks the record against its pack and contract (`problems`); exits 1 when a task fails. `--base` is the CI mode: it covers tasks whose record changed and done tasks whose contract did. It needs the history back to each task's base, so check out the full history in CI |

### Sleep

`ari sleep` takes one mode at a time. [The design](https://github.com/r5n-labs/clis/blob/develop/packages/ariadne/docs/design.md#sleep) explains the rehearsal, the ledger and what is borrowed from the sleep framework.

| Option | Effect |
| --- | --- |
| none | The deterministic pass: prunes the journals of done tasks, archives duplicates, decayed entries and entries over the byte budget, and reports the candidates for an agent's judgement |
| `--apply <file>` | Applies a proposal of `merges`, `promotions`, `archive` and an optional `reason`. Refused, with the entries and tasks named and nothing written, when it retires an entry that one of the last `knowledge.rehearsalTasks` done tasks used and that nothing active replaces |
| `--force` | With `--apply`: also retire `constraint` and `decision` entries, and entries that recent tasks used |
| `--dry-run` | With any mode: run every check, print what would change with a diff of each entry, and write nothing, not even the ledger |
| `--if-due` | Run the pass only when sleep is due (a done task still has a journal, the active knowledge exceeds `knowledge.maxBytes`, or candidates wait); otherwise say that nothing is due and exit 0 |
| `--undo [<id>]` | Undo a ledger entry (default: the latest that changed knowledge and is not undone): archived files come back byte for byte, created files are removed, promoted notes are reopened. Refused, changing nothing, when a file is no longer as the entry left it. Pruned journals cannot be restored |

`--apply`, `--undo` and `--if-due` exclude each other. Each real run prints the id of its ledger entry, `<git-path>/ari/sleep/<timestamp>.json`.

```json
{ "pruned": [{ "task": "…", "events": 12 }], "archived": [{ "id": "…", "reason": "duplicate", "supersededBy": "…" }], "activeBytes": 4210, "maxBytes": 60000, "candidates": { "clusters": [], "notes": [], "decisions": [] }, "ledger": "20261202T101530123Z" }
```

With `--dry-run` the same document has no `ledger`, and has `"dryRun": true` and `"changes": [{ "id", "change": "created" | "archived" | "replaced", "reason", "supersededBy", "diff": ["-old line", "+new line"] }]`. `--apply` returns `{ "created": [{ "id", "kind", "origin" }], "archived": [{ "id", "supersededBy" }], "promoted": [{ "task", "notes" }], "ledger" }`, and `--if-due` returns `{ "due": { "due", "reasons", "journaled", "activeBytes", "maxBytes", "candidates": { "clusters", "notes", "decisions" } }, "sleep": <report, or null when nothing is due> }`. `--undo` returns `{ "undoes", "restored": [{ "id", "sha256" }], "removed": [{ "id", "sha256" }], "unpromoted": [{ "task", "notes" }], "journalsNotRestored": ["…"], "ledger" }`.

The settings live under `knowledge` in `.ari/config.json`: `rehearsalTasks` (default 10, `0` turns the rehearsal off) and `sleepOnStop` (default `false`: the `stop` hook event also runs the pass when the stop is allowed and a done task has a journal or the knowledge is over budget). Neither is part of the gates hash.

### Snapshots

[The design](https://github.com/r5n-labs/clis/blob/develop/packages/ariadne/docs/design.md#snapshots) explains what a snapshot holds, why a restore writes only designs and how it differs from sleep. `ari snapshot` with no subcommand saves; `list`, `show` and `restore` read and restore. All four take `--json`.

| Command | Effect |
| --- | --- |
| `ari snapshot [--task <id>] [--reason <text>]` | Saves one entry for the task, `manual` trigger. An empty `--reason` is a usage error (exit 2). Without `--task` it needs an active task |
| `ari snapshot list [--task <id>]` | Lists the entries of all tasks, or of one |
| `ari snapshot show <id>` | Prints the summary and the saved context pack |
| `ari snapshot restore <id> [--dry-run]` | Restores the design files that differ; `--dry-run` says what it would write and writes nothing, not even the log entry |

A restore is refused, with exit 1 and nothing changed, when the entry's text does not match its stated hashes, the task is `done`, the current contract differs from the entry's (`ari amend`), the entry names a file that is not exactly an artifact path of the task's pack, or a file to write is a symbolic link or lies behind one. Artifacts of a pack outside `.ari/designs/` are listed in `notRestored` and left alone. A restore that wrote files adds a `restore` entry with the bytes it replaced; it says that an approval of the previous bytes no longer applies.

```json
{ "saved": true, "id": "20261202T101530123Z", "task": "add-profile-inheritance", "pack": "sdlc", "stage": "design", "status": "active", "artifacts": [".ari/designs/add-profile-inheritance.md"], "context": { "sha256": "…", "estimatedTokens": 812, "knowledge": ["…"] }, "pruned": [], "warnings": [] }
```

`saved` is `false`, with the `id` of the entry that is still current, when nothing changed. `list` returns `{ "entries": [{ "id", "at", "task", "kind": "save" | "restore", "trigger", "reason", "stage", "status", "artifacts", "estimatedTokens", "restores", "pruned" }], "unreadable": [{ "id", "problem" }] }`, and `show` returns `{ "entry": <the entry file>, "integrity": { "ok", "problems": [] } }`. `restore` returns:

```json
{
  "snapshot": "20261202T101530123Z",
  "task": "add-profile-inheritance",
  "dryRun": false,
  "written": [{ "path": ".ari/designs/add-profile-inheritance.md", "before": "<sha256, or null when the file was missing>", "sha256": "…" }],
  "unchanged": [],
  "notRestored": [],
  "ledger": "20261202T101611004Z",
  "notice": "An approval covers the exact bytes it was given for, …",
  "context": { "sha256": "…", "estimatedTokens": 812, "knowledge": ["…"], "text": "# add-profile-inheritance: …" }
}
```

`ledger` is `null` with `--dry-run` and when nothing differed. The settings live under `snapshots` in `.ari/config.json`: `auto` (default `true`: a snapshot is also saved before a compaction, after `ari approve` and when `ari done` advances a stage, best effort and never blocking) and `keep` (default 25 entries per task, saves and restores together; the oldest are deleted after a write and named in the new entry's `pruned`). Neither is part of the gates hash. `ari uninstall` and `ari sleep` leave the entries alone.

## Agents

`ari run` and `ari review` start the agents named in `.ari/config.json`. Ariadne never adds permission-bypass flags to them: each command carries the least privilege its job needs.

### `ari agents add <preset> [--name <name>] [--model <model>] [--role task|review|both]` (JSON)

Adds an agent from a preset to `agents.<name>` (the name defaults to the preset's). It validates the whole configuration first and keeps the file's other keys, its formatting and `$schema`. A second run with the same options reports `unchanged`; a different entry under the same name is refused with exit 1, as is a configuration that is already invalid. An unknown preset or role is a usage error.

| Preset | `command` (role `task`) | Review command (role `review`) | `modelFlag` |
| --- | --- | --- | --- |
| `claude` (Claude Code) | `claude -p {prompt} --permission-mode acceptEdits` | `claude -p {prompt} --tools Read,Grep,Glob --permission-mode dontAsk --strict-mcp-config` | `--model` |
| `codex` (Codex CLI) | `codex exec --sandbox workspace-write {prompt}` | `codex exec --sandbox read-only {prompt}` | `--model` |
| `gemini` (Gemini CLI) | `gemini --approval-mode auto_edit -p {prompt}` | `gemini --approval-mode plan -p {prompt}` | `--model` |

`--role review` writes the review command as `command`; `--role both` writes the task command as `command` and the review command as `reviewCommand`. Each agent also asks for its own sign-in, which ari never handles. A preset writes no `env`, so the agent starts with the base environment: an agent that reads its API key from a variable needs `"env": ["<NAME>"]` in its entry (an agent signed in through its own login only needs `HOME`).

```json
{
  "action": "updated",
  "entry": { "command": ["codex", "exec", "--sandbox", "read-only", "{prompt}"], "model": "gpt-5.5", "modelFlag": "--model", "roles": ["review"] },
  "name": "codex",
  "preset": "codex"
}
```

### `ari agents remove <name>` (JSON)

Removes `agents.<name>`: `{ "name", "action": "removed" }`, or `unchanged` when there is no such agent. While `routing` or `review.agent` names the agent, it is refused with exit 1 and the path that names it.

### `ari agents list` (JSON)

Lists the agents by name and the routing. `env` holds variable names only: ari never prints their values. `inheritEnv` is `true` for an agent that gets the whole environment, and the text output says so.

```json
{
  "agents": [
    { "name": "codex", "roles": ["review"], "command": ["codex", "exec", "--sandbox", "read-only", "{prompt}"], "reviewCommand": null, "model": "gpt-5.5", "modelFlag": "--model", "env": ["OPENAI_API_KEY"], "inheritEnv": false, "timeoutSeconds": 1200 }
  ],
  "routing": { "default": { "agent": "claude", "model": null }, "stages": {}, "review": null }
}
```

### `ari agents detect` (JSON)

Looks for each preset's binary on `PATH` and runs only `<binary> --version`, for at most five seconds. `version` is the first line it prints, or `null` when it fails.

```json
{ "agents": [{ "preset": "claude", "label": "Claude Code", "binary": "claude", "path": "/usr/local/bin/claude", "version": "2.1.333 (Claude Code)" }, { "preset": "gemini", "label": "Gemini CLI", "binary": "gemini", "path": null, "version": null }] }
```

### Agent configuration

| Key | Meaning |
| --- | --- |
| `command` | Required argument array. `{prompt}` is replaced with the prompt and `{model}` with the model |
| `reviewCommand` | The argument array used when the agent reviews; defaults to `command` |
| `model` | The model to use when neither `--model` nor the routing names one |
| `modelFlag` | The option that ari appends, followed by the model, when the command has no `{model}`, for example `--model` |
| `env` | Names of environment variables to pass, such as the API key an agent reads. The agent gets only these and a base set: `HOME`, `PATH`, `USER`, `LOGNAME`, `SHELL`, `TERM`, `TMPDIR`, `TZ`, `LANG`, `LC_ALL`, `LC_CTYPE` and the `XDG_*_HOME` directories. Without `env` it gets the base set alone. Git's location variables are never passed |
| `inheritEnv` | `true` passes ari's whole environment, except git's location variables, which is what every agent without `env` used to get. It is an explicit choice, covered by the gates hash of the review agent, and cannot be combined with `env`. Prefer `env`: an agent that inherits everything sees every token in your shell |
| `timeoutSeconds` | Stops the agent and every process of its group after this many seconds. A review defaults to `checkTimeoutSeconds` |
| `roles` | `task`, `review` or both; defaults to `["task"]`. `ari run` needs `task`, `ari review` and the review gate need `review` |

The model comes from `--model`, else from the routing entry that chose the agent, else from `model`. A model with no `{model}` in the command and no `modelFlag`, and a `{model}` without a model, are errors.

`routing` chooses agents when no `--agent` is given:

```json
{
  "routing": {
    "default": "claude",
    "stages": { "red": "codex:gpt-5.5", "refactor": { "agent": "claude", "model": "opus" } },
    "review": "gemini"
  }
}
```

An entry is an agent name, `"<agent>:<model>"` (split at the first colon) or `{ "agent", "model" }`. `stages` maps a stage name to an entry and falls back to `default`; `review` is the agent for `ari review`. An entry that names an agent the configuration does not define, or one without the needed role, is a validation error that names its path, such as `routing.stages.red`.

### `ari run [--agent <name>] [--model <model>] [--task <id>]` (JSON)

Drives a task headlessly. It starts the task when needed (the given ready task, else the active one, else the next startable one), runs the agent with the context pack, the current instruction and, after a failure, the failing gates, waits for it to exit, runs `ari done`, and repeats until the task is done or blocked. When the agent ran `ari done` itself, that result counts and no second attempt is made; when it blocked the task, the run ends as `blocked`. The attempt budget bounds the failures. The agent runs in its own process group, without a terminal, and stops with ari when ari is interrupted or its `timeoutSeconds` pass. Exits 1 unless the task is done. In JSON mode the agent's stdout goes to stderr.

Without `--agent`, each turn takes the agent that `routing` gives the current stage. Every agent that the run may use is checked before a task starts. `agent` is the `--agent` value, or `null` when the routing chose; each turn names its own.

```json
{
  "task": "…",
  "agent": null,
  "outcome": "done",
  "turns": [
    { "stage": "red", "agent": "codex", "model": "gpt-5.5", "agentExitCode": 0, "timedOut": false, "outcome": "advanced", "failing": [] },
    { "stage": "green", "agent": "claude", "model": null, "agentExitCode": 0, "timedOut": false, "outcome": "done", "failing": [] }
  ]
}
```

### `ari review [--agent <name>] [--model <model>] [--task <id>] [--argus | --no-argus] [--argus-verdicts | --no-argus-verdicts]` (JSON)

Has a review agent judge the change of the active task (or `--task`, which must have started) and records nothing. The agent comes from `--agent`, else `routing.review`, else `review.agent`, and needs the `review` role.

Ariadne commits a snapshot of the working tree (an unreferenced commit, which git's garbage collection removes later; no ref or index changes), checks it out in a temporary worktree outside the repository and runs the agent's review command there, with the contract, the files changed since the task's base and their diff (cut to fit about 120 KB) in the prompt. The agent must print exactly one JSON object, bare or as the only fenced block:

```json
{ "verdict": "fail", "findings": [{ "severity": "major", "file": "src/profiles/merge.ts", "line": 42, "summary": "The child's null values erase the parent's" }] }
```

`severity` is `critical`, `major`, `minor` or `info`; `file` and `line` may be `null`, and every key is required. The review fails closed: it fails when the agent exits non-zero, times out, prints more than 1 MiB, prints anything else, answers `pass` with a critical or major finding, changes a file in its copy, or when the working tree changes while it runs. Exits 1 unless the review passed.

```json
{ "task": "…", "stage": "implement", "agent": "codex", "model": "gpt-5.5", "ok": false, "verdict": "fail", "findings": [{ "…": "…" }], "problems": [], "exitCode": 0, "timedOut": false, "durationMs": 48211 }
```

`problems` lists every fail-closed reason. An interrupt stops the agent with its process group and removes the temporary worktree.

#### What the review copy holds

An agent CLI loads configuration from its working directory, and the configuration of a reviewer must not come from the change that it reviews. So the copy differs from the snapshot in these ways, for `ari review` and the review gate, whatever the agent's argv:

- `.claude`, `.mcp.json`, `.codex`, `.gemini` and `.agents`, files and directories, at any depth and in any letter case, carry the suffix `.ari-withheld`, whether the change touches them or not. They stay readable under that name.
- `.env` and everything whose name starts with `.env.` (`.env.local`, `.env.production` and the like), files and directories, at any depth and in any letter case, are not in the copy. The diff in the prompt still shows a change to a tracked one, as git stores it.
- Instruction files are `CLAUDE.md`, `CLAUDE.local.md`, `AGENTS.md`, `AGENTS.override.md` and `GEMINI.md`, and in a `.claude` directory also `CLAUDE.md`, `AGENTS.md` and `rules/**/*.md`, which keep their places while the rest of that directory is renamed. They stay as they are unless the change touches them. A touched one carries the suffix, and its own name holds the version at the task's base, when that was a regular file. One that is a symbolic link carries the suffix even when untouched, because it can lead anywhere in the change; a CLI that reads only that name then gets no instructions from it. Inside a renamed directory every instruction file carries the suffix too.
- `.npmrc`, `.yarnrc`, `.yarnrc.yml`, `bunfig.toml`, `.tool-versions`, `mise.toml` and `.mise.toml` choose the registry, the runtime version or the program that a package manager, a runtime or a version manager starts from the working directory. They follow the rule for instruction files: one that the change touches carries the suffix, and its own name holds the version at the task's base (a new one leaves nothing under its own name); one that the change leaves alone stays, and a symbolic link carries the suffix.
- An instruction file can import other files with `@path`. ari follows these imports, and the imports of what they import, outside code spans and fenced code blocks. An imported file that the change touches is treated like a touched instruction file, and a symbolic link that an import goes through carries the suffix. An import of a file that the second bullet leaves out, or of anything that the first bullet renames or that lies inside it, finds nothing, unless it names one of the instruction files above.
- Every filter driver that your git configuration defines (`filter.<name>.clean`, `smudge` and `process`) is switched off for the git commands that check the copy out, prepare it and hash it, whichever attributes file selects it, so preparing the copy runs no filter program and every file holds what git stores for it: for an encrypted file the stored text, and for a file that Git LFS tracks its pointer. ari also writes a renamed file from what git stores for it, and a `.gitattributes` above a file that keeps its place in a renamed directory keeps its place too. Preparing the copy writes no decrypted content to your repository.
- While the agent runs, the copy is a git repository of its own: its `HEAD` is the snapshot, it reads the objects of your repository, and it has the branches, tags and remote-tracking branches of your repository, so a review command can compare against them. It has none of your remotes, hooks or git configuration, and the filter drivers above are switched off in its configuration too, because its files hold what git stores for them. What the agent writes to its git configuration is discarded with the copy.

The prompt tells the reviewer about the suffix, and its list of changed files and its diff keep the real names. A changed file in the copy is one that differs from the copy as ari prepared it. Every git command that ari runs in the copy, including the two hashes that make that comparison, runs without git hooks, whatever `core.hooksPath` the repository sets, and with the filters above switched off; the hashes of your working tree before and after the review run without hooks too. Every git command of ari, the argus commands and the agent look programs up only through the absolute entries of `PATH`, so a relative entry such as `bin` or `node_modules/.bin` names nothing, neither in the copy nor in your repository. The copy must lie outside the repository, because an agent CLI also reads configuration and instructions from the parent directories of its working directory: when the temporary directory (`TMPDIR`) is inside the repository, the review fails with `ReviewCopyInsideRepository` before anything is prepared. If a file already has the suffixed name, the review fails with `ReviewCopyNameTaken` before the agent starts, and if the name of a configured filter has an `=` or a line break, which cannot be passed to git on a command line, it fails with `ReviewCopyFilterName`.

Project settings of the agent CLIs are among the renamed files. Sign-in, provider, proxy, model and permission settings that a project keeps there or in a tracked `.env`, and those in the `.claude/settings.local.json` of your own checkout, therefore do not apply to a review agent, and neither do project skills, subagents, slash commands, MCP servers, a Gemini CLI `context.fileName` or the hooks that ari installed for the project. Put what a reviewer needs in your user-level settings, in the agent's `env` or in its argv. A review command must not name a renamed or missing path, such as `--mcp-config .mcp.json` or a script under `.claude/`.

User-level and managed settings of a CLI apply as before, and so do the user-level MCP servers and hooks that they start, which run with the copy as their working directory and read the project files of the copy as it holds them. The `claude` preset adds `--strict-mcp-config` to its review command, so that Claude Code starts no MCP server from your user settings for a review; the other presets have no such flag. The agent names above are the ones that Claude Code, Codex CLI and Gemini CLI document, and the settings files are those of the common package managers, runtimes and version managers; file names that you configured a CLI to read in addition, imports that lead outside the copy (such as an absolute or `~/` path), imports of a `.gitattributes` file (ari does not follow them, so that file stays as the change has it, because git applies the attributes of the copy from it), the files of other agent CLIs, a program that your review command names by a relative path (it is looked up in the copy) and the programs that your own review command or your user-level servers start from the copy (a package runner can take a program from the `node_modules` of the copy) are not covered.

#### Argus candidates as evidence

With `review.argus` configured, `ari review` and the `review` gate (when `review.agent` runs it) add a section to the prompt, headed "Candidates from a decision model (not verified defects)". It lists what [Argus](https://github.com/r5n-labs/clis/blob/develop/packages/argus/README.md) flagged in the files that the task changed: the file and line, the target, the question, the answer and the confidence, the most confident first. The section is a lead for the reviewer, not a finding. It cannot add a finding, a problem or a verdict, the answer format and every fail-closed rule stay as they are, and a review that argus did not help is exactly the review that you had before. Off unless `review.argus` is set; `--no-argus` leaves it out of one run, and `--argus` insists on it (see below).

```json
{
  "review": {
    "agent": "codex",
    "argus": { "config": "/path/outside/the/repo/argus/config.json", "mode": "cached", "maxBytes": 6000 }
  }
}
```

| Key | Meaning |
| --- | --- |
| `config` | Required. The path of the argus config, absolute or relative to the repository root. Its `root` must be this repository |
| `command` | The argument array that starts argus, default `["argus"]`, found through `PATH`. The subcommand and options are added after it |
| `mode` | `cached` (default) reads the answers that argus already holds with `argus run --dry-run`: no model request, no credentials. `run` calls `argus run`, which asks the model for the missing answers of the changed files |
| `limit` | In `run` mode, the most requests that one review lets argus make (`--limit`), default 25, at most 1000 |
| `maxBytes` | The most bytes that the section may take in the prompt, default 6000, at most 20000. Candidates beyond it are counted in a last line, never cut in half. The whole prompt keeps its 120 KB budget, and the section leaves the diff at least 20 KB of it |
| `timeoutSeconds` | Stops argus and its process group after this many seconds; defaults to `checkTimeoutSeconds` |
| `verdicts` | `false` by default. `true` lets the reviewer answer candidates and sends those answers back to argus, see [Answers about candidates](#answers-about-candidates) |

How it runs:

- **A process of the configuration.** Argus starts only for a trusted configuration (see [Trust](#trust)): `review.argus` is part of what the record pins, and `ari trust` lists the command, the variables that argus gets and, in `run` mode, that source code goes to the model endpoint. An untrusted configuration refuses with `ConfigNotTrusted` whatever `--argus` says.
- **A minimal environment.** Argus gets the base set that agents get (`PATH`, `HOME` and the locale, terminal and `XDG_*` variables) and the URL variables `TYPESAFE_API_URL`, `CLEF_API_URL` and `CLEF_FLASH_API_URL`, which in `cached` mode only decide which cached answers match (answers from a custom endpoint have their own identity); never the whole environment. Only the `argus run` step of `run` mode also gets the keys `TYPESAFE_API_KEY`, `CLEF_API_KEY` and `CLEF_FLASH_API_KEY` and `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_AUTH_TOKEN`, when they are set; the snapshot and import steps of verdicts get none of them. ari never prints their values.
- **The change only.** The invocation is `argus run --dry-run --config <config> --base <the task's base> --json` (with `verdicts` on, see below, `argus report create` replaces it), or in `run` mode `argus run --config <config> --base <the task's base> --limit <limit> --only <the changed files> --json`. `--only` makes argus spend `limit` on the files of the change instead of on whatever comes first, without changing any identity in its cache. ari keeps only the flagged answers whose file is among the changed files, and counts the checked, pending and blocked checks of those files. Argus lists a file that its grammar cannot parse under `skipped` and gives it no checks; for each such file in the change, `argus.warnings` gains `argus could not parse <path> and gave no leads for it`, which the text output prints too. The verdict and the exit status stay as they were.
- **`run` mode sends source code away.** The changed files' source goes to the endpoint of argus's model (TypeSafe, or Cloudflare for Clef; `TYPESAFE_API_URL` moves the first, and `CLEF_API_URL` or `CLEF_FLASH_API_URL` moves a Clef model to a self-hosted endpoint). `ari review` says so on stderr before it starts argus, and the result says so too (`modelRequestsAllowed`, and a line in the text output and in the gate details). Argus sends nothing for answers that it already holds.
- **The tree must not change.** The review compares the working tree with the one it hashed, so argus must not write into it. `config` must resolve outside the repository, or the `cache`, `reports`, `reviews` and `verifications` directories beside it must be ignored by git; otherwise the review refuses with `ArgusStateInRepository` and a hint, before argus starts. The review hashes the tree before argus starts and again once it has finished, and stops with `ArgusChangedTree` when they differ, whatever the reviewer would have said.

When argus is missing, fails, prints something that is not its JSON report, reviews another project or does not finish in time, the review continues without the section and `argus.warnings` says why (and the text output prints it as `~ argus gave no evidence: ...`). With `--argus` the same condition fails the command with `ArgusUnavailable` and a hint, before the reviewer starts. `--argus` without `review.argus` fails with `ArgusNotConfigured`. A trust, placement or tree failure is never a warning.

The JSON result gains an `argus` object only when argus was configured and not turned off:

```json
{
  "argus": {
    "mode": "cached", "used": true,
    "candidates": 3, "included": 3, "omitted": 0,
    "checked": 12, "pending": 2, "blocked": 0,
    "modelRequestsAllowed": false, "warnings": []
  }
}
```

`candidates` counts the flagged answers in the changed files, `included` and `omitted` how many fit the byte cap, and `checked`, `pending` and `blocked` the checks of those files by status. In `cached` mode a high `pending` means that argus has not answered yet: run `argus run` yourself, or use `mode: "run"`. The gates hash covers `review.argus`, so dropping it from a task in progress needs `ari amend`.

#### Answers about candidates

By default what the reviewer concludes about a candidate is thrown away. With `review.argus.verdicts` set to `true`, or `--argus-verdicts` for one run (`--no-argus-verdicts` turns a configured key off for one run), the reviewer can answer candidates explicitly and ari stores those answers in argus with `argus report verify`. It needs argus evidence in the same run, so `--argus-verdicts` with `--no-argus` is a usage error, and without `review.argus` it fails with `ArgusNotConfigured`. The `review` gate behaves like the key: with `review.argus.verdicts` set, a gate run sends the answers too, and the flags apply to `ari review` only.

```json
{ "review": { "agent": "codex", "argus": { "config": "/path/outside/the/repo/argus/config.json", "verdicts": true } } }
```

- **Where the IDs come from.** With the key on, ari asks argus for a review snapshot of the changed files, `argus report create --config <config> --base <the task's base> --only <the changed files> --json` (in `run` mode after `argus run`, as before), instead of `argus run --dry-run`. Argus saves the snapshot and its verdict template beside its config, so outside the repository, and ari reads the candidates and their review IDs from that output and the template; it never derives an identity itself. Each candidate in the prompt section carries the first characters of its review ID in square brackets (at least 8, more when two would collide). A candidate that argus already holds a settled verdict for is not in the template, so it is left out of the section. A snapshot of the changed files only becomes the latest snapshot beside that config, so use a separate argus config for reviews that ari runs, or pass `--snapshot` to argus's report commands.
- **What the reviewer may add.** The required answer stays as above and unchanged for everyone who does not turn this on. With the key on and at least one candidate in the prompt, the section asks for an optional array in the same JSON object: `"candidates": [{ "id": "3fa9c1d2", "verdict": "confirmed", "rationale": "…" }]`. `verdict` is `confirmed`, `false_positive`, `deferred` or `uncertain`, and the `rationale` must say why. A reviewer answers only the candidates that it checked.
- **Nothing is guessed.** An entry that is not an object with exactly `id`, `verdict` and `rationale`, that names an ID which is not in the prompt, that has an unknown verdict or an empty rationale is dropped with a warning. An ID that is answered more than once is dropped entirely, because the answers cannot be told apart. A candidate that is not answered stays blank in the template and unreviewed in argus. A `candidates` value that is not a list is ignored with a warning. The array is read after the verdict and has no effect on it: `verdict`, `findings`, `problems`, `ok` and the exit status are what they would be without it, and an invalid array never makes a passing review fail.
- **When it is sent.** Only after the review has run cleanly (the agent finished in time, printed one valid answer, changed nothing in its copy, and the working tree did not change) and at least one answer survived. ari fills the version 2 template with those answers and no evidence files, puts it in a temporary directory outside the repository (mode 0600, removed on every path, also on an interrupt) and starts `argus report verify <file> --config <config> --base <the task's base> --json`. The reviewer model recorded with the answers is the review agent's model when it has one, otherwise argus's default `unknown`; ari never invents an identity. The `report verify` process gets the same minimal environment as `cached` mode, so no model credential, and makes no model request.
- **Argus decides.** Its own validation (stale evidence, unknown IDs, missing rationales) is authoritative. A rejection, a non-zero exit, a timeout or a missing argus becomes a warning and the review's result and exit status stay as they were. Only a trust failure or a working tree that changed during the import stops the command, as for evidence. With `--argus-verdicts`, a failure before the review (argus missing, no snapshot) fails with `ArgusUnavailable` and a hint, like `--argus`.
- **The trust record pins it.** With the key set, `ari trust` lists `argus report create` and `argus report verify` next to the other argus command, with their environment. Without the key a configuration pins, and hashes in the gates hash, exactly what it did before.

The JSON `argus` object gains `verdicts` when the key is on and argus answered:

```json
{
  "argus": {
    "verdicts": { "snapshotId": "…", "offered": 3, "answered": 2, "sent": 2, "saved": 2 }
  }
}
```

`offered` counts the candidates with an ID in the prompt, `answered` the entries that survived, `sent` the verdicts written into the file for argus (0 when the review did not run cleanly or nothing was answered) and `saved` what argus reports as imported. The text output adds `argus verdicts: …` and the warnings. `candidates` in the `argus` object counts only candidates that are open in argus.

### An example set-up

Claude Code implements, Codex reviews on another model in the review gate, and Gemini CLI gives a second opinion:

```sh
ari agents add claude
ari agents add codex --role review --model gpt-5.5
ari agents add gemini --role review
```

```json
{
  "agents": {
    "claude": { "command": ["claude", "-p", "{prompt}", "--permission-mode", "acceptEdits"], "modelFlag": "--model", "roles": ["task"], "env": ["ANTHROPIC_API_KEY"], "timeoutSeconds": 1800 },
    "codex": { "command": ["codex", "exec", "--sandbox", "read-only", "{prompt}"], "model": "gpt-5.5", "modelFlag": "--model", "roles": ["review"] },
    "gemini": { "command": ["gemini", "--approval-mode", "plan", "-p", "{prompt}"], "modelFlag": "--model", "roles": ["review"] }
  },
  "routing": { "default": "claude", "review": "gemini" },
  "review": { "command": null, "agent": "codex" }
}
```

`ari run` gives every stage to Claude Code, the `review` gate of `sdlc`'s review stage asks Codex, and `ari review` asks Gemini CLI. To make the second opinion a gate as well, add a `command` gate to a project pack:

```yaml
- { kind: command, run: "ari review --agent gemini --json" }
```

## Trust

`.ari/config.json` and the project packs in `.ari/packs/` can start processes. A repository that you only cloned could use that to run code on your machine the moment you type `ari run` or `ari done`, so ari asks you once per machine to trust the commands, as direnv does for an `.envrc`.

### `ari trust [--yes] [--revoke]` (JSON)

Shows the commands that ari would run for this repository and whether you trust them. In a terminal, an untrusted configuration is followed by the question "Trust these commands?", whose default is no. `--yes` trusts without asking, which is also how you trust from a script after reading the commands yourself. `--revoke` forgets the record of this repository; it cannot be combined with `--yes`.

```json
{
  "root": "/path/to/repo",
  "state": "untrusted",
  "sha256": "…",
  "trustedSha256": null,
  "trustedAt": null,
  "commands": [
    { "source": "agents.claude.command", "command": "claude -p {prompt} --permission-mode acceptEdits", "model": "appends --model {model} when a model is named", "environment": "the base set of variables only" },
    { "source": "regression.setup[0]", "command": "bun install", "environment": null }
  ],
  "action": "none",
  "environment": false
}
```

- `state` is `trusted`; `untrusted` (no record); `changed` (a record exists, but the commands differ from it); or `not-required` (the configuration starts no command, so there is nothing to trust).
- `action` is `trusted` when this run recorded trust, `revoked` when it removed the record, and `none` otherwise. `environment` is true when `ARI_TRUST_CONFIG=1` is set.
- Exits 0 when the state is `trusted` or `not-required`, after a grant or a revoke, and when `ARI_TRUST_CONFIG=1` is set. Exits 1 while the commands are untrusted, so a script can ask `ari trust --json` whether to go on.
- `model` is present on an agent command that a model name reaches, and says how: through `{model}` in the command, or appended after `modelFlag`, with `agents.<name>.model` as the default. The text output and the prompt show it under the command.
- In the text output and in the prompt, control, format (bidirectional formatting included) and line or paragraph separator characters in a command appear as `\uXXXX` escapes; newlines and tabs stay as they are, and the further lines of a multi-line command are indented by four spaces under their entry. `--json` carries the strings unchanged.

**What the record pins.** The SHA-256 of the canonicalised executable part of the configuration: every entry of `agents` with all its keys (`command`, `reviewCommand`, `model`, `modelFlag`, `env`, `inheritEnv`, `timeoutSeconds`, `roles`), `review.command`, `review.argus` (every key), `regression.setup` and the `command` gates of the project packs. Changing any of them makes the state `changed`. The routing, the default pack, `testGlobs`, the timeouts and the other settings are outside it, because they only choose among commands that the record already pins. A model that `routing`, `review.model` or `--model` names replaces `agents.<name>.model` in `{model}` or after `modelFlag` without changing the record; check that the command and `modelFlag` that you trust are safe with any model name. A record belongs to the real path of the repository's root, so each git worktree is trusted on its own, and a symbolic link to a trusted repository counts as that repository.

**Where it lives.** `~/.ari/trust/<sha256 of the real path>.json` holds the path, the SHA-256 and the time (mode 0600); `HOME` moves the directory. A record that cannot be read, or names another path, counts as no trust.

**What it gates.** ari checks the record at the point where it starts the process, and refuses with exit 1, the tag `ConfigNotTrusted` and a hint that names `ari trust` and `ARI_TRUST_CONFIG`, in these cases only:

| Command or gate | Needs trust when |
| --- | --- |
| `ari run`, `ari review`, the `review` gate with `review.agent` | an agent starts (`agents.<name>.command` or `reviewCommand`) |
| the `review` gate with `review.command` | the command runs |
| `ari review` and the `review` gate with `review.argus` | argus starts (`review.argus.command`) |
| the `regression` gate | `regression.setup` is not empty |
| a `command` gate of a project pack | the command runs |

That reaches `ari check`, `ari done` and the MCP tools `ari_check` and `ari_done` when the stage has such a gate. A refusal happens before the command starts and records nothing: no failed attempt, no journal entry, no started task.

**What it never blocks.** Everything else works in an untrusted repository: `ari next`, `list`, `show`, `context`, the memory commands, `ari scope`, `ari verify`, `ari replay`, `ari agents list`, the git hooks (`ari scope --staged` and `ari verify`), the agent hooks, the MCP read tools, and `ari check` and `ari done` for stages whose gates only run the contract's checks and invariants.

**What it does not cover.** The `checks` and `invariants` of a task contract (`.ari/tasks/*.md`) are shell commands that ari runs in `ari check`, `ari done`, `ari verify` and `ari replay`, as `npm test` runs a package script: with the trust you already give the repository's code. A hostile contract is a hostile package script. Read a contract before you start its task, and review `.ari/` of a repository you do not know, as `ari trust` shows only the configuration's commands. The record does not stop an agent that you started from changing the repository; it makes ari refuse to run the commands of a configuration that changed.

**Who may trust.** The order is: `ARI_TRUST_CONFIG=1` in the environment (exactly `1`; nothing is recorded); a record whose SHA-256 matches; the prompt of a terminal (not with `--json`); otherwise the refusal. Set the variable in CI, where the repository is checked out for a reason you control. ari does not pass it to agents with a minimal environment, so a nested `ari` that an agent starts needs the record.

`ari init`, `ari install`, `ari agents add` and `ari agents remove` keep trust across their own edits: when the configuration was trusted, or started no command, before the edit, they record the configuration that they wrote. When the configuration brought commands that you have not trusted, they edit it and record nothing.

## Integrations

### `ari mcp serve`

A [Model Context Protocol](https://modelcontextprotocol.io) server on stdin and stdout, which an agent starts. Each line is one JSON-RPC 2.0 message; stdout carries only protocol messages and logs go to stderr. It ends when stdin closes. The repository is found from the directory the agent starts it in, on every call.

It supports protocol `2026-07-28`, where every request carries its version and capabilities in `_meta` and `server/discover` describes the server, and answers `initialize` for clients of `2025-11-25`, `2025-06-18`, `2025-03-26` and `2024-11-05`, with their version or the newest of them. An unsupported version gets error `-32022` with the supported list; batches, unknown methods (`-32601`) and unknown tools (`-32602`) are refused.

| Tool | Does what |
| --- | --- |
| `ari_next` | `ari next` |
| `ari_list`, `ari_show` | `ari list`, `ari show <id>` |
| `ari_new`, `ari_ready`, `ari_start` | `ari new`, `ari ready <id>`, `ari start <id>` |
| `ari_check`, `ari_done` | `ari check`, `ari done` |
| `ari_note`, `ari_context`, `ari_knowledge_search` | `ari note`, `ari context`, `ari knowledge search` |
| `ari_block` | `ari block <id> --reason <question>` |
| `ari_snapshot`, `ari_snapshot_list`, `ari_snapshot_show` | `ari snapshot [--task <id>] [--reason <text>]`, `ari snapshot list [--task <id>]`, `ari snapshot show <id>` |

Each tool returns the JSON document of the matching `--json` command, as `structuredContent` (from protocol `2025-06-18`) and as text, with `isError` set where the command would exit non-zero, such as a failing gate. Invalid arguments and other failures return the error document. `ari approve`, `ari amend`, `ari resolve`, `ari trust`, `ari install`, `ari uninstall`, `ari setup`, `ari snapshot restore`, `ari sleep --apply`, `ari knowledge restore` and `ari doctor` are for people and have no tool: no tool name or argument names them, and a test pins the tool set and that list. Tool calls run one at a time.

Every tool carries `readOnlyHint` (and `destructiveHint` where it applies) in its `tools/list` entry. `ari_next`, `ari_list`, `ari_show`, `ari_context`, `ari_knowledge_search`, `ari_snapshot_list` and `ari_snapshot_show` are marked read-only; `ari_snapshot` is marked additive and idempotent, because it writes nothing when the plan is unchanged since the latest snapshot. The `ari_snapshot_*` documents are those of the [`ari snapshot`](#snapshots) commands, and `ari_new`, `ari_ready`, `ari_start`, `ari_check`, `ari_note`, `ari_context` and `ari_done` give the same documents as their commands at every step of a design flow, which a test runs through the stdio server.

### `ari mcp install --agent <name> [--scope project|user]` (JSON)

Registers `ari mcp serve` as the server `ari` in an agent's MCP configuration, with the same guarantees as `ari hooks install`: it merges with what is there, a second run changes no byte, and a file of the wrong shape is refused. A server named `ari` that ari did not write is never replaced. The scope defaults to `project`.

| Agent | Project scope | User scope | Entry |
| --- | --- | --- | --- |
| `claude` (Claude Code) | `.mcp.json` | refused: run `claude mcp add --scope user ari -- ari mcp serve` | `mcpServers.ari`: `command`, `args` |
| `codex` (Codex CLI) | `.codex/config.toml`, read in trusted projects only | `~/.codex/config.toml` | `[mcp_servers.ari]`: `command`, `args`, `tool_timeout_sec = 900` |
| `gemini` (Gemini CLI) | `.gemini/settings.json` | `~/.gemini/settings.json` | `mcpServers.ari`: `command`, `args`, `timeout: 900000` (milliseconds) |
| `cursor` (Cursor) | `.cursor/mcp.json` | `~/.cursor/mcp.json` | `mcpServers.ari`: `type: "stdio"`, `command`, `args` |

The Codex table sits between a `# ari:begin` and a `# ari:end` line at the end of the file, and ari parses the result before it writes it. It refuses a file that already defines `[mcp_servers.ari]` outside those lines, a damaged pair of lines, and a file it cannot extend without breaking, and prints the lines to add yourself.

```json
{ "agent": "codex", "scope": "project", "file": ".codex/config.toml", "action": "updated", "server": "ari" }
```

### `ari mcp uninstall --agent <name> [--scope project|user]` (JSON)

Removes ari's server and nothing else. When nothing has changed the file since install, it gives back the file that install found, byte for byte, or removes the file that install created (`removed`). Otherwise it removes only the `ari` entry or the marked Codex block.

### `ari mcp list` (JSON)

```json
{ "agents": [{ "agent": "codex", "label": "Codex CLI", "files": [{ "scope": "project", "file": ".codex/config.toml", "installed": true }, { "scope": "user", "file": "~/.codex/config.toml", "installed": false }] }] }
```

### `ari skills install --agent <name> [--skill <list>] [--scope project|user]` (JSON)

Writes ariadne's skills: six `SKILL.md` files for the agent and, for `claude` only, a seventh, each in its own directory, each loaded on demand by its description. `--skill` names some of them, comma-separated; the default is all that the agent gets (seven for `claude`, six for the others). Naming a skill that the agent does not get, such as `ariadne-setup` for `codex`, is a usage error (exit 2) that names the agents that get it. The scope defaults to `project`.

| Skill | Load it when |
| --- | --- |
| `ariadne` | the repository has an `.ari/` directory: the loop, what each gate means, what only people do |
| `ariadne-design` | a feature needs a design, or a task is in the design stage of `feature` or `sdlc` |
| `ariadne-contract` | a request has to become a contract: the pack, scope, lock, criteria and checks, `ari ready` and `ari start` |
| `ariadne-implement` | a task is in an implement stage, by pack: `basic`, `tdd`, `bugfix`, `refactor` and `feature` or `sdlc` |
| `ariadne-review` | a task is in review: `ari review`, the severities, the review gate, Argus candidates and the answers about them |
| `ariadne-memory` | something is worth keeping, or the context was reset: `ari note` and its kinds, `ari knowledge search`, `ari context`, `ari snapshot show`, `ari sleep` |
| `ariadne-setup` | a person types `/ariadne-setup` in Claude Code: it is written with `disable-model-invocation: true`, so a model never starts it, and only for `claude` |

| Agent | Project scope | User scope |
| --- | --- | --- |
| `claude` (Claude Code) | `.claude/skills/<skill>/SKILL.md` | `~/.claude/skills/<skill>/SKILL.md` |
| `codex` (Codex CLI) | `.agents/skills/<skill>/SKILL.md` | `~/.agents/skills/<skill>/SKILL.md` |
| `gemini` (Gemini CLI) | `.gemini/skills/<skill>/SKILL.md` | `~/.gemini/skills/<skill>/SKILL.md` |
| `cursor` (Cursor) | `.cursor/skills/<skill>/SKILL.md` | `~/.cursor/skills/<skill>/SKILL.md` |

Every file keeps its own receipt. A second run changes no byte, and a copy that someone edited is brought back to the current text. A `SKILL.md` at one of those paths that ari did not write is refused for that skill only: the other skills are written, the entry says `refused`, and the command exits 1. An installation that has only `ariadne`, from before there were six, gets the others and a refreshed `ariadne` on the next run, and a Claude Code installation from before `ariadne-setup` gets that skill. Some agents read more than their own directory: Gemini CLI also reads `.agents/skills`, and Cursor also reads `.claude/skills` and `.agents/skills`, so one install can serve several agents, and two installs that one agent reads give it every skill twice, except `ariadne-setup`, which only the copy for Claude Code holds (`ari install` names it when it warns).

The result is a list with one entry for each skill, in the order of the table above:

```json
[
  { "agent": "claude", "file": ".claude/skills/ariadne/SKILL.md", "scope": "project", "skill": "ariadne", "action": "created" },
  { "agent": "claude", "file": ".claude/skills/ariadne-review/SKILL.md", "scope": "project", "skill": "ariadne-review", "action": "refused", "reason": ".claude/skills/ariadne-review/SKILL.md exists and ari did not write it" }
]
```

`action` is `created`, `updated`, `unchanged` or `refused`; only a refused entry has a `reason`.

### `ari skills uninstall --agent <name> [--skill <list>] [--scope project|user]` and `ari skills list` (JSON)

Uninstall removes the skills that ari wrote, and the directories that this leaves empty, and gives back the original bytes of a file that install replaced; a skill of the same name that ari did not write stays, as `unchanged`. The result has the shape of the install result, with `action` `removed`, `restored` or `unchanged`.

`list` shows every skill with its description and, for each agent and scope, whether each is installed and current:

```json
{
  "skills": [{ "name": "ariadne", "description": "Work through this repository's Ariadne (ari) tasks, …", "agents": ["claude", "codex", "gemini", "cursor"] }],
  "agents": [{
    "agent": "claude",
    "label": "Claude Code",
    "files": [
      { "scope": "project", "skill": "ariadne", "file": ".claude/skills/ariadne/SKILL.md", "installed": true, "current": true },
      { "scope": "project", "skill": "ariadne-design", "file": ".claude/skills/ariadne-design/SKILL.md", "installed": false, "current": false }
    ]
  }]
}
```

`installed` means that the file carries ari's mark, and `current` that it is byte for byte what this ari writes. The text output prints each skill with its description, then one line for each agent and scope: `7 of 7 current` for `claude` (`6 of 6` for the other agents), `not installed`, or the skills that are missing or outdated. Each skill lists the `agents` that get it.

### `ari hooks install --agent <name>` (JSON)

Installs hooks into a project-scope settings file, merging with what is there: existing keys, comments and other hooks stay, earlier ari entries are replaced in place, and a second run reports `unchanged` and changes no byte. A file that is not a JSON object is refused. `--agent` is required.

```json
{ "agent": "claude", "file": ".claude/settings.json", "action": "updated", "events": ["before-edit", "before-shell", "after-tool", "stop", "pre-compact", "session-start"] }
```

Every hook runs `ari hook <agent> <event>`, so `ari` must be on the agent's `PATH`. Agents ask you to trust new project hooks: Codex CLI and Gemini CLI skip them until you do.

A hook that cannot run, crashes or times out blocks the edit or the command in Claude Code 2.1.295 or later ([`onFailure: "block"`](https://code.claude.com/docs/en/hooks)), Cursor (`failClosed`) and GitHub Copilot CLI. Earlier versions of Claude Code, Codex CLI and Gemini CLI let it go ahead.

| Agent | Support | File | ari event: agent event (matcher) |
| --- | --- | --- | --- |
| `claude` (Claude Code) | verified | `.claude/settings.json` | before-edit: `PreToolUse` (`Edit\|Write\|NotebookEdit`); before-shell: `PreToolUse` (`Bash\|PowerShell\|Monitor`); after-tool: `PostToolUse` (`Edit\|Write\|NotebookEdit\|Bash\|PowerShell\|Monitor`); stop: `Stop`; pre-compact: `PreCompact` (`manual\|auto`); session-start: `SessionStart` (`startup\|resume\|clear\|compact\|fork`) |
| `codex` (Codex CLI) | verified | `.codex/hooks.json` | before-edit: `PreToolUse` (`^apply_patch$`); before-shell: `PreToolUse` (`^Bash$`); after-tool: `PostToolUse` (`^(Bash\|apply_patch)$`); stop: `Stop`; pre-compact: `PreCompact` (`manual\|auto`); session-start: `SessionStart` (`startup\|resume\|clear\|compact\|fork`) |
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

### `ari hooks uninstall --agent <name>` (JSON)

Removes ari's hooks and nothing else. When nothing has changed the settings file since `ari hooks install`, it gives back the file that install found, byte for byte, or removes the file that install created (`removed`). Otherwise it removes ari's handlers and the event lists that they leave empty, and keeps the file. With `--agent git` it removes the git hooks marked `# ari:managed`. `ari uninstall` runs this and the MCP and skill uninstallers for every agent at once. The `before-shell` hook denies `ari hooks uninstall` to agents.

```json
{ "agent": "claude", "file": ".claude/settings.json", "action": "updated" }
```

### `ari hooks list` (JSON)

```json
{ "agents": [{ "agent": "claude", "label": "Claude Code", "support": "verified", "file": ".claude/settings.json", "events": ["…"], "installed": true }] }
```

### `ari hook <agent> <event>`

Called by an agent: reads the agent's JSON payload on stdin, normalises it into one of six events and prints the decision in the agent's own format. It has no `--json` mode. An unknown agent or event, or an event the agent's adapter lacks, is a usage error (exit 2). A payload that is not a JSON object denies `before-edit` and `before-shell`, and exits 1 for the other events.

| Event | Decision |
| --- | --- |
| `before-edit` | Deny a path outside the active task's scope, inside its `lock`, under `.ari/` other than task contracts (`.ari/tasks/*.md`) and designs (`.ari/designs/**`), or in the parts of `.git` that hold hooks, configuration, refs and ari's state. Paths resolve against the payload's `cwd` and through links; the project that holds the path decides, and a path outside every ari project is allowed |
| `before-shell` | Deny a command that runs in an ari project, or names a path in one, and in which `ari approve`, `ari trust`, `ari setup`, `ari uninstall`, `ari hooks uninstall`, `git commit --no-verify` (`-n`) or another `core.hooksPath` appears as words; deny a plain write that `before-edit` would deny; ask when a command mentions `.ari` or a locked file and can write in a way that ari does not resolve; otherwise allow. It is early feedback for common mistakes and does not resolve shell code, so an agent can get past it: `ari done`, `ari verify`, the git hooks and CI decide. [The design](https://github.com/r5n-labs/clis/blob/develop/packages/ariadne/docs/design.md#what-the-shell-hook-is-for) lists the rules and what they do not analyse |
| `after-tool` | Append an `edit`, `shell` or `tool` event to the task's journal; never blocks |
| `stop` | Block while the current tree differs from the tree of the task's last passing evidence, telling the agent to run `ari check` and `ari done`; never block twice in a row for the same tree. With `knowledge.sleepOnStop`, run the sleep pass once the stop is allowed and a journal or the budget needs it; a failure only warns |
| `pre-compact` | Save a [snapshot](#snapshots) of the task this worktree holds (a failure only warns), then run the sleep pass |
| `session-start` | Give the agent the task's context pack; with no active task, a bounded [brief](#the-session-brief) |

Without an active task, `before-edit` and `before-shell` only protect ari's records and state and refuse `ari approve`, `ari trust`, `ari setup`, `ari uninstall`, `ari hooks uninstall` and commits that skip git hooks; the other events allow, and `session-start` prints the [brief](#the-session-brief). A contract that changed after its approval, or a project that ari cannot read, denies edits and plain writes until it is amended or repaired. `before-edit` and `before-shell` deny when ari itself fails, and ask when ari has no answer after 20 seconds. The other events allow then, and write a warning to stderr.

| Agent | Deny | Block at stop | Context |
| --- | --- | --- | --- |
| Claude Code, Codex CLI | `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"…"}}` | `{"decision":"block","reason":"…"}` | plain text |
| Gemini CLI | `{"decision":"deny","reason":"…"}` | `{"decision":"deny","reason":"…"}` | `{"hookSpecificOutput":{"additionalContext":"…"}}` |
| Cursor | `{"permission":"deny","user_message":"…","agent_message":"…"}` | `{"followup_message":"…"}` | `{"additional_context":"…"}` |
| GitHub Copilot CLI | `{"permissionDecision":"deny","permissionDecisionReason":"…"}` | `{"decision":"block","reason":"…"}` | `{"additionalContext":"…"}` |

Claude Code receives an ask as the same document with `"permissionDecision":"ask"`. The other agents have no ask decision that ari can use, so they receive a deny.

An allow prints nothing, except `{}` for a Codex CLI or Cursor stop and other Cursor events, `{"permission":"allow"}` for Cursor's shell hook and `{"permissionDecision":"allow"}` for Copilot's tool hook. Every decision exits 0.

#### The session brief

When a session starts and this worktree holds no active task, `session-start` prints a brief instead of nothing, in the agent's own format (the table above). It is plain text and is built from files alone: no model, no network and no process. In this order:

1. A status line: `No task is active in this worktree. Run 'ari next' for the next action.`; `No task is active in this worktree and none is ready to start. Run 'ari next'.` when tasks exist but none can start; or, for a repository without tasks, only `No Ariadne tasks yet. Create one with 'ari new "<title>"'.`
2. `Tasks:` the tasks that can be worked on, `- <id>: <title> (<pack>, <status>)`: active ones first (also one that no worktree holds), then ready ones whose `depends` are all done, each group by id.
3. One line naming the latest snapshot of an active task (`Latest snapshot of an active task: <id> of "<task>" (<reason or trigger>); 'ari snapshot show <id>' prints what it saved.`), left out when there is none; to find it the hook reads at most the newest 40 snapshot entries.
4. `Constraints and decisions:` the active `constraint` and `decision` knowledge entries that have no `scope`, ranked by id, one line each.

The brief never exceeds `context.briefBytes` bytes (default 2000). Whole lines are kept in the order above, a line that does not fit is left out, and a last line says how many were left out (`Left out to fit context.briefBytes: 3 items. 'ari list' and 'ari knowledge list' show everything.`); `ari list` and `ari knowledge list` show everything. `hooks.brief` (default `true`) switches the brief off, and the hook then prints nothing, as before. Neither setting is part of the gates hash or the trust digest. A part that cannot be read (a broken knowledge file, say) is left out and named in a warning on stderr; the hook still exits 0. With an active task the output is the task's context pack, as it always was.
