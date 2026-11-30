# Ariadne design

Ariadne (`ari`) gives coding agents a thread through a task: a contract that says what "done" means, gates that the CLI evaluates itself, and a memory that stays small as a project grows. It works with any agent that can run a shell command, and with humans.

## Principles

1. **The CLI decides when work is done.** An agent never closes a task by describing it. `ari done` runs the contract's checks, compares the diff with the declared scope and records evidence. CI can replay that evidence.
2. **Authority lives in git and CI, not in the agent harness.** Agent hooks give early feedback. Git hooks and `ari verify` in CI enforce the same rules for every agent and every person.
3. **Methodologies are data.** SDLC, TDD, bugfix, spec-driven, refactor and spike are packs of stages built from a small set of gates. A project can add its own packs.
4. **Memory is tiered by how often it changes,** after the sleep framework (Behrouz et al., "Language Models Need Sleep", arXiv 2606.03979): a fast scratch journal, task notes, and slow project knowledge. Consolidation runs before the fast tier is discarded, prunes what was consolidated, and keeps only what earns its place.
5. **Small and fast.** No daemon, no server, no database. Every command is one short process that reads plain files. Output is deterministic: the same state produces the same bytes.

## Files

| Path | Tracked | Owner | Content |
|---|---|---|---|
| `.ari/config.json` | yes | people | Project configuration |
| `.ari/tasks/<id>.md` | yes | people and agents | Task contract: YAML front matter and a Markdown body |
| `.ari/tasks/<id>.json` | yes | `ari` only | Task record: status, stage, frozen hashes, attempts, evidence, notes, history |
| `.ari/knowledge/<kid>.md` | yes | `ari` | Project knowledge entries (L2) |
| `.ari/packs/<name>.yaml` | yes | people | Custom methodology packs |
| `<git-path>/ari/active.json` | no | `ari` | Active task of this worktree |
| `<git-path>/ari/journal/<id>.jsonl` | no | `ari` | Scratch journal (L0) of this worktree |
| `<tmpdir>/ari-base-*` | no | `ari` | Temporary base worktrees for regression gates, outside the repository |

`<git-path>` is `git rev-parse --git-path .`, so per-worktree state never collides between parallel agents. Records are written atomically (temporary file and rename) with sorted keys and two-space indentation. New contracts and knowledge entries are written to a temporary file and linked into place, so they appear complete or not at all and never replace an existing file. `ari new` writes the record before the contract, so an interrupted create leaves at most a record that no task lists and the next create reuses.

Agents must not edit `.ari/tasks/*.json`, `.ari/config.json` or `.ari/knowledge/**` directly; hook adapters block those edits.

## Task contract

`ari new "<title>"` creates `.ari/tasks/<id>.md` with a template. The id is a slug of the title's first eight words, cut at a word boundary to at most 64 characters, with `-2`, `-3` and so on appended on collision.

```markdown
---
title: Add profile inheritance
pack: tdd
scope:
  - packages/atlas/src/profiles/**
lock:
  - packages/atlas/src/profiles/inheritance.test.ts
depends: []
criteria:
  - id: AC-1
    text: A child profile's values override its parent's
    checks: [inheritance]
checks:
  inheritance:
    run: bun test packages/atlas/src/profiles/inheritance.test.ts
    expect: pass
    timeout: 120
invariants:
  - bun check
budget:
  attempts: 3
---
Profiles may declare `extends`. Merge the parent environment before the child.
```

| Field | Rule |
|---|---|
| `title` | Required, non-empty |
| `pack` | Defaults to `config.pack`; must name a built-in or project pack |
| `scope` | Required, non-empty list of globs; the files the task may change |
| `lock` | Globs that must stay byte-identical from `start` onwards; each must match at least one file that git tracks or would track (escape `[ ] { } * ?` with a backslash) |
| `depends` | Task ids that must be `done` before `start` |
| `criteria` | Required for every pack except `spike`; each has a unique `id`, `text`, and at least one existing check name |
| `checks` | Map of name to `{ run, expect, timeout }`; `expect` is `pass` (default), `fail` or `regression`; `timeout` in seconds defaults to `config.checkTimeoutSeconds`, and a value beyond the timer limit (about 24.8 days) means no practical limit |
| `invariants` | Commands that must exit 0 at every implementation gate |
| `budget.attempts` | Failed `ari done` calls allowed before the task blocks; defaults to 3 |

Paths under `.ari/` are always outside every scope check, and every check runs with the repository root as its working directory through `sh -c`.

## Lifecycle

```
draft ──ready──▶ ready ──start──▶ active ──done (last stage)──▶ done
                   ▲                │  ▲
                   │              block resolve
                   │                ▼  │
                   └───(never)── blocked
```

| Command | From | To | Effect |
|---|---|---|---|
| `ari ready <id>` | draft | ready | Validates the contract and pack, and that `depends` names existing tasks without forming a cycle |
| `ari start <id>` | ready | active | Requires dependencies done and free of cycles, no active task in this worktree, the task not held by another worktree, no uncommitted changes outside `.ari/` (tracked changes, staged or not, and untracked files not ignored), and every `lock` glob matching a file. Records the base commit, the contract hash, the hashes of locked files and stage 0. Sets the worktree's active task |
| `ari start <id>` | active or blocked | unchanged | Adopts a task that no worktree holds (a fresh clone, a removed worktree, a deleted pointer): sets this worktree's active task and changes nothing in the record |
| `ari done` | active | active (next stage) or done | Evaluates the current stage's gates (below) |
| `ari amend <id> --reason <text> [--onto <ref>]` | any but done | unchanged | Re-freezes the contract hash, the lock hashes and, for an active or blocked task, the current stage's test hashes; withdraws the current stage's approvals. `--onto` (active or blocked only) moves the base to the merge base of `HEAD` and `<ref>`, after a rebase onto or a merge of upstream work. Records the reason, the hashes and any base move in history |
| `ari block <id> --reason <text>` | active | blocked | Records the question for a human |
| `ari resolve <id> --answer <text>` | blocked | active | Records the answer as a task note and as a `decision` knowledge entry, and resets attempts |
| `ari approve <id>` | active | unchanged | Records a human approval for the current stage; hook adapters refuse this command from agents |

`ari done` first checks that the contract hash still matches the frozen one; a changed contract needs `ari amend`. The contract hash is the SHA-256 of the text with any byte order mark removed and line endings normalised to LF, as the parser reads it. On success it stores the stage evidence and advances; after the last stage the task is `done`, the active pointer is cleared and the task's journal is consolidated: its statistics (events by type, and `failedAttempts`, the failed attempts in the record's history) go into `journalStats` and the journal is deleted. On failure it stores the failed attempt, increments `attempts`, prints every failing gate with the tail of its output and exits 1; when `attempts` reaches the budget the task becomes `blocked` with the reason "attempt budget exhausted".

`ari check` evaluates the same gates without recording an attempt or advancing.

`ari next` prints exactly one next action, computed only from the records, contracts, packs and the active pointers of every worktree:

1. An active task in this worktree: its current stage instruction and the commands to run (`ari check`, `ari done`).
2. A blocked task in this worktree: show its question and `ari resolve`.
3. Otherwise the first active or blocked task that no worktree holds: `ari start <id>` to adopt it.
4. Otherwise the first `ready` task whose dependencies are done and that no other worktree holds, ordered by dependency depth then id: `ari start <id>`.
5. Otherwise the first problem by task id, as a `fix` action: a contract or record that cannot be read, or a `ready` task whose dependencies form a cycle or name an unknown task.
6. Otherwise the first `draft` task: `ari ready <id>` after completing its contract.
7. Otherwise: `ari new "<title>"`.

Steps 1 and 2 read only this worktree's task, so a broken contract elsewhere never hides them, and `ari list` reports unreadable tasks beside the valid ones instead of failing.

## Gates

| Gate | Passes when |
|---|---|
| `criteria` | Every criterion names at least one check and every named check exists |
| `checks` | Each selected check's exit status matches the stage expectation: `pass` means exit 0, `fail` means a non-zero exit status; a check that times out or is killed by a signal matches neither. Selection is `all` or `criteria` (checks bound to criteria) or `expect:<value>` |
| `invariants` | Every invariant exits 0 |
| `scope` | Every file changed since the base commit (tracked changes, staged or not, plus untracked files not ignored) matches `scope` |
| `locked` | Every file matching `lock` that git tracks or would track has the hash recorded at `start` (or at the last `amend`); ignored files are never hashed |
| `tests-unchanged` | Files matching `config.testGlobs` inside `scope` are unchanged since the stage started (or since the last `amend`). Test files outside the scope are guarded by the scope gate, so every stage with `tests-unchanged` must also have `scope` |
| `regression` | For every check with `expect: regression`: it fails on the base commit with the task's test files applied, and passes on the working tree |
| `artifact` | The file at `path` (with `{id}` replaced by the task id) exists and has at least `minBytes` bytes (default 200) |
| `approval` | An approval for the current stage is recorded |
| `review` | `config.review.command` exits 0, or, when none is configured, an approval is recorded |
| `command` | The pack's command exits 0 |

Gates run in pack order, and every gate that needs the changed files lists them when it runs, so a file written by an earlier check or invariant counts. Checks and invariants run sequentially in contract order with the configured timeout. Their stdout and stderr are captured, never inherited. Each runs in its own process group, which is killed once the command exits, so background processes it started never outlive it. Evidence keeps the command, exit code, expectation, outcome, duration, the SHA-256 of the output and its last 60 lines (at most 8 KB).

The regression gate creates a detached worktree of the base commit in the system temporary directory, outside the repository, so module resolution there cannot reach the working tree's dependency directories. It copies the changed files that match `config.testGlobs` into it (regular files, and symbolic links as links; directories such as embedded repositories are skipped), deletes the ones the task deleted, runs `config.regression.setup` commands there, runs each regression check, and removes only that worktree. A failure there that comes from a missing toolchain rather than from the bug still counts as a failure; the base output tail is kept in the evidence so a reviewer can tell.

Each stage evidence entry also stores the tree hash of the working tree, computed before the gates run with a temporary index (`git add -A` then `git write-tree`) and excluding `.ari/tasks/*.json`. A working tree that git cannot index, such as one holding an embedded repository without a commit, fails `ari done` before any check runs and records no attempt. The stop hook compares it with the current tree to know whether gates have passed since the last change.

## Packs

A pack is an ordered list of stages. Each stage has a name, an instruction shown by `ari next`, and gates.

| Pack | Stages and gates |
|---|---|
| `basic` | **implement**: criteria, checks(criteria, pass), invariants, scope, locked |
| `sdlc` | **design**: artifact `.ari/designs/{id}.md`, approval → **implement**: criteria, checks(all, pass), invariants, scope, locked → **review**: review, scope |
| `tdd` | **red**: criteria, checks(criteria, fail), scope → **green**: checks(all, pass), tests-unchanged, invariants, scope, locked → **refactor**: checks(all, pass), tests-unchanged, invariants, scope, locked |
| `bugfix` | **reproduce**: checks(expect:regression, fail), scope → **fix**: regression, checks(all, pass), invariants, scope, locked |
| `spec-driven` | **specify**: criteria, approval → **implement**: checks(all, pass), invariants, scope, locked |
| `refactor` | **refactor**: tests-unchanged, checks(all, pass), invariants, scope, locked |
| `spike` | **explore**: artifact `.ari/designs/{id}.md`, scope |

In `tests-unchanged`, "since the stage started" means since the previous stage's evidence, or since `start` for the first stage.

Spike findings live with the designs because every Markdown file in `.ari/knowledge/` must be a knowledge entry; `ari sleep --apply` can promote them.

Project packs live in `.ari/packs/<name>.yaml` and use the same shape (a stage with `tests-unchanged` must also have `scope`):

```yaml
name: hotfix
description: Smallest safe fix with a regression proof
stages:
  - name: fix
    instruction: Write a regression test, then the fix.
    gates:
      - { kind: regression }
      - { kind: checks, select: all, expect: pass }
      - { kind: scope }
```

Agent and team practices that are not gates map onto the same primitives: work in progress is one active task per worktree, and an appetite is `budget.attempts`.

## Memory

| Tier | Where | Written by | Lifetime | In context |
|---|---|---|---|---|
| L0 journal | `<git-path>/ari/journal/<id>.jsonl` | hook adapters and `ari` itself | until the task is consolidated | last `config.context.journalTail` events |
| L1 task notes | `notes` in the task record | `ari note` | with the task | all notes of the task, newest first |
| L2 knowledge | `.ari/knowledge/<kid>.md` | `ari note --global`, `ari resolve`, `ari sleep --apply` | until archived | ranked, within budget |

A knowledge entry:

```markdown
---
kind: constraint
scope: ["packages/atlas/src/**"]
sources: ["add-profile-inheritance"]
status: active
supersedes: []
created: "2026-11-29"
---
Profile resolution must stay synchronous: `atlas run` resolves before spawning.
```

`kind` is one of `fact`, `decision`, `constraint`, `pattern` or `gotcha`. The id is a slug of the first words of the text, de-duplicated like task ids. An entry body is at most `config.knowledge.maxEntryBytes` bytes.

### Context pack

`ari context [id] --budget <tokens>` assembles the context for a task. Tokens are estimated as UTF-8 bytes divided by four. Sections are filled in a fixed order until the budget is spent:

1. Task header: id, title, pack, stage, stage instruction, status. Always included.
2. Contract: scope, lock, criteria with their checks, check commands and invariants. Always included.
3. The last failed attempt: failing gates and output tails.
4. Active `constraint` and `decision` entries whose scope matches a file inside the task scope, or which have no scope.
5. Task notes, newest first.
6. Other active entries ranked by BM25 against the task title, body and criteria, ties broken by id.
7. The journal tail.

When anything is left out, the pack ends with a line that counts what was omitted and why. In JSON mode the result has the sections, the included knowledge ids, the estimated tokens and the SHA-256 of the Markdown text. Every call appends a `context` event with the included ids to the journal, and `ari done` copies the ids used during the task into its record, so usage can be counted from tracked files on any clone.

### Sleep

`ari sleep` consolidates memory. It runs automatically when a task reaches `done` and from the pre-compaction hook, and on demand.

The deterministic pass always runs:

1. **Prune.** For each `done` task with a journal, store journal statistics in its record (events by type, and `failedAttempts`) and delete the journal. `ari done` already does this for the task it finishes.
2. **Deduplicate.** Active entries of the same kind whose normalised texts (lower case, collapsed white space) have a normalised Levenshtein similarity of at least `config.knowledge.duplicateSimilarity` (0.95) are duplicates: the newer one is archived with `supersededBy` pointing at the older.
3. **Decay.** A `fact`, `pattern` or `gotcha` entry that was not used by any of the last `config.knowledge.decayAfterTasks` (25) done tasks, and is older than those tasks, is archived. `constraint` and `decision` entries are never archived automatically.
4. **Budget.** While the active entries exceed `config.knowledge.maxBytes`, archive the eligible entry with the lowest utility (uses in done tasks, then age, then id).

It then reports candidates that need judgement: clusters with similarity between `config.knowledge.mergeSimilarity` (0.75) and the duplicate threshold, notes of done tasks not yet promoted, and pairs of active `decision` entries with overlapping scope.

`ari sleep --apply <file>` applies an agent's proposal after validating it:

```json
{
  "merges": [{ "replace": ["kid-a", "kid-b"], "entry": { "kind": "pattern", "scope": [], "text": "..." } }],
  "promotions": [{ "task": "add-profile-inheritance", "notes": [0, 2], "entry": { "kind": "gotcha", "scope": [], "text": "..." } }],
  "archive": ["kid-c"]
}
```

Every referenced id must exist and be active, every entry must respect the size limit and use a valid kind and valid globs, and `constraint` or `decision` entries can be archived or replaced only with `--force`. Nothing is written unless the whole proposal is valid. Merged entries record `supersedes`, replaced entries are archived, and promoted notes are marked.

### Replay

`ari replay [--since <ref>]` re-runs the checks of every `done` task whose scope matches a file changed since the reference (default `HEAD~1`). A regression check must pass. It reports each task that no longer passes, with the knowledge entries that cite it as a source, and exits 1 when any task regressed.

## Verification

`ari verify` re-evaluates the reproducible gates of done tasks on the current tree: checks, invariants, locked files and scope against the recorded base. For a committed done task, scope covers the files changed between the base and the first commit whose record carries the task's final stage evidence, so later record edits such as notes or promotions do not widen it. A task fails verification when an outcome differs from its evidence or when a done task has no evidence.

- `ari verify --base <ref>` verifies tasks whose record changed between `<ref>` and `HEAD`; this is the CI mode.
- `ari verify --all` verifies every done task.
- Without either it verifies the active task's last evidence and done tasks with uncommitted record changes.

`ari scope [--staged]` checks the active task's scope only; it is the pre-commit hook. Without an active task it passes unless `config.requireTask` is true.

## Integration

| Layer | Works with | Provided by |
|---|---|---|
| Instructions | every agent that reads `AGENTS.md` | `ari init` writes a managed block between `<!-- ari:begin -->` and `<!-- ari:end -->` |
| Self-description | every agent with a shell | `ari --help --json` |
| Git hooks | every agent and person | `ari hooks install --agent git`: `pre-commit` runs `ari scope --staged`, `pre-push` runs `ari verify` |
| CI | everything merged | `ari verify --base <ref>` as a required check |
| Agent hooks | agents with lifecycle hooks | `ari hooks install --agent <name>`; the agent calls `ari hook <name> <event>` |
| Headless runs | agents with a non-interactive mode | `ari run --agent <name>` |

Hook adapters translate each agent's payload into five normalised events and translate the decision back:

| Event | Decision |
|---|---|
| `before-edit` | Deny a path outside the active task's scope, inside `lock`, or under `.ari/` (except contracts and designs, which include spike findings) |
| `before-shell` | Deny `ari approve` and `git commit --no-verify`; otherwise allow |
| `after-tool` | Append a journal event; never blocks |
| `stop` | Block while the active task's current stage has no passing evidence for the current tree, telling the agent to run `ari done`; never block twice in a row for the same tree |
| `pre-compact` | Run the deterministic sleep pass |
| `session-start` | Print the context pack |

Without an active task every event allows. Adapters only exist for agents whose hook protocol is documented; others use the instruction, git and CI layers.

`ari run --agent <name> [--task <id>]` drives a task headlessly: it starts the task when needed, sends the agent the context pack and the current instruction, waits for it to exit, runs `ari done`, and repeats with the failure report until the task is done, blocked or out of attempts. The agent command comes from `config.agents.<name>.command`, an argument array in which `{prompt}` is replaced. Ariadne never adds permission-bypass flags.

## Configuration

```json
{
  "pack": "basic",
  "requireTask": false,
  "checkTimeoutSeconds": 300,
  "testGlobs": ["**/*.test.*", "**/*.spec.*", "**/*_test.*", "**/tests/**", "**/__tests__/**"],
  "regression": { "setup": [] },
  "review": { "command": null },
  "context": { "budget": 6000, "journalTail": 20 },
  "knowledge": { "maxEntryBytes": 1200, "maxBytes": 60000, "decayAfterTasks": 25, "duplicateSimilarity": 0.95, "mergeSimilarity": 0.75 },
  "agents": {}
}
```

## Security

Checks, invariants, review commands and regression setup are shell commands from the repository, with the same trust as package scripts. Ariadne runs them with the repository root as the working directory and the caller's environment, captures their output, and never prints environment values.
