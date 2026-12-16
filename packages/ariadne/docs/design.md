# Ariadne design

Ariadne (`ari`) gives coding agents a thread through a task: a contract that says what "done" means, gates that the CLI evaluates itself, and a memory that stays small as a project grows. It works with any agent that can run a shell command, and with humans.

## Principles

1. **The CLI decides when work is done.** An agent never closes a task by describing it. `ari done` runs the contract's checks, compares the diff with the declared scope and records evidence. CI can replay that evidence.
2. **Authority lives in git and CI, not in the agent harness.** Agent hooks give early feedback. Git hooks and `ari verify` in CI enforce the same rules for every agent and every person.
3. **Methodologies are data.** SDLC, TDD, bugfix, spec-driven, refactor, spike and feature are packs of stages built from a small set of gates. A project can add its own packs.
4. **Memory is tiered by how often it changes,** after the sleep framework (Behrouz et al., "Language Models Need Sleep", arXiv 2606.03979): a fast scratch journal, task notes, and slow project knowledge. Consolidation runs before the fast tier is discarded, prunes what was consolidated, and keeps only what earns its place.
5. **Small and fast.** No daemon, no server, no database. Every command is a foreground process that reads plain files. `ari run` can run for hours and starts agent processes; after a crash, the next `ari run` finds what the dead run left and stops only what it can prove it started. Output is deterministic: the same state produces the same bytes.

## Files

| Path | Tracked | Owner | Content |
|---|---|---|---|
| `.ari/config.json` | yes | people | Project configuration |
| `.ari/tasks/<id>.md` | yes | people and agents | Task contract: YAML front matter and a Markdown body |
| `.ari/tasks/<id>.json` | yes | `ari` only | Task record: status, stage, frozen hashes, attempts, evidence, notes, history |
| `.ari/knowledge/<kid>.md` | yes | `ari` | Project knowledge entries (L2) |
| `.ari/packs/<name>.yaml` | yes | people | Custom methodology packs |
| `<git-path>/ari/active.json` | no | `ari` | Active task of this worktree |
| `<git-path>/ari/journal/<id>.jsonl` | no | `ari` | Scratch journal (L0) of this worktree (mode 0600 in a directory of mode 0700) |
| `<git-path>/ari/locks/<id>.lock` | no | `ari` | Held while one `ari` process updates the record; a lock whose process is gone is broken. `sleep.ledger.lock` makes sleep passes, applies and undos of this worktree take turns, and archiving or unarchiving a committed knowledge entry takes it too; `snapshots.lock` does the same for snapshots and restores. `knowledge.ids.lock` is held while a note, an answer or a sleep apply chooses a new knowledge entry's id and writes the file, so an apply never records an id that a note took after it planned. `tasks.claim.lock` lives in the common git directory's `ari/locks/` and makes task starts of every worktree take turns |
| `<git-path>/ari/sleep/<timestamp>.json` | no | `ari` | Sleep ledger: one entry for every sleep pass that changed something, every `--apply` and every undo; the newest 200 are kept (mode 0600 in a directory of mode 0700, [Sleep](#sleep)) |
| `<git-path>/ari/snapshots/<timestamp>.json` | no | `ari` | Snapshots of a task's plan and context, and the log of each restore (mode 0600 in a directory of mode 0700, [Snapshots](#snapshots)) |
| `<git-common-dir>/ari/run/lock.json` | no | `ari` | The lock of the `ari run --all` that runs tasks from this clone: run id, pid, host, start token, root, branch and start time; removed when the run ends and taken over when its process is gone ([Unattended runs](#unattended-runs)) |
| `<git-common-dir>/ari/run/branch.json` | no | `ari` | Where ari last left the integration branch (`tip`) and where it is moving it (`next`), so a move outside ari stops the next run |
| `<git-common-dir>/ari/run/tasks/<id>.json` | no | `ari` | The lease of a task that a run took: its worktree, branch, fork, state, the process that drives it and its agent's process group |
| `<git-common-dir>/ari/run/reports/<run>.json` | no | `ari` | The newest 20 run reports (mode 0600) |
| `<git-common-dir>/ari/run/turns/<run>.jsonl` | no | `ari` | The run ledger: a `launch` and an `exit` line for every agent process of the run and a `settled` line per settle, appended under `run/locks/turns.lock` (mode 0600, [Run ledger](#run-ledger)) |
| `<git-common-dir>/ari/run/logs/<run>/<task>-<n>.log`, `<task>-<n>-review.log` | no | `ari` | The output of each agent process of the run (mode 0600 in directories of mode 0700); the turns files and logs of the newest 20 runs are kept |
| `<git-common-dir>/ari/run/logs/<run>/notify.log` | no | `ari` | The output of every `run.notify` command of the run, appended (mode 0600), pruned with the run's other logs ([Notifications](#notifications)) |
| `<git-common-dir>/ari/run/workers/<run>/<id>.log`, `<id>.json` | no | `ari` | The stderr and the report of each worker process of a run with two or more workers (mode 0600 in directories of mode 0700), pruned with the ledger's files ([Parallel workers](#parallel-workers)) |
| `<main checkout>/.ari-worktrees/<id>` | no | `ari` | The worktree of a task that a run drives, on the branch `ari/task/<id>`; removed without `--force` after the task is integrated |
| `<git-path>/ari/hooks.json` | no | `ari` | Receipts of the files that `ari install` wrote hooks into, so uninstall can give back the original bytes |
| `<git-path>/ari/settings-keys.json` | no | `ari` | The settings keys that an adapter added beside its hooks (Claude Code's `autoMemoryEnabled`), so uninstall removes only those, and only while they still hold ari's value (mode 0600) |
| `<git-path>/ari/mcp.json`, `skills.json`; `~/.ari/receipts/` | no | ari 0.7 | Receipts of the MCP server entries and skills that ari 0.7 installed; ari reads them only to give those files back with `ari uninstall --mcp --skills` |
| `<tmpdir>/ari-base-*`, `<tmpdir>/ari-index-<tag>-*` | no | `ari` | Temporary base worktrees for regression gates and temporary indexes, outside the repository; removed on success, failure and SIGINT, SIGTERM or SIGHUP. `<tag>` is the first 12 hex digits of the SHA-256 of the repository's real path, so that `ari doctor` can tell whose directory a killed run left behind (a base worktree says so through its `.git` link); doctor reports leftovers older than an hour and never deletes them |

`<git-path>` is `git rev-parse --git-path .`, so per-worktree state never collides between parallel agents. The journals, the sleep ledger and the snapshots hold shell commands, the original bytes of archived entries and context packs with local knowledge, so their files are created with mode 0600, also as temporary files, and every write clears the group and other bits of their directory: a directory that ari or an earlier version created with mode 0755 becomes 0700, and one that a person made read-only stays read-only, because ari never gives itself a permission back. An older journal of mode 0644 becomes 0600 at its next append. Only a directory's owner can change its mode, so this state belongs to the user who runs ari, as the run ledger's directories already do: a write into such a directory that another user owns and left open fails. Records are written atomically (temporary file and rename) with sorted keys and two-space indentation. Every change to an existing record re-reads it under its lock, so a note written while `ari done` runs its gates is kept; when another command changed the status, stage, approvals, contract or frozen hashes meanwhile, `ari done` refuses to record the now outdated result. New contracts and knowledge entries are written to a temporary file and linked into place, so they appear complete or not at all and never replace an existing file. `ari task --new` writes the record before the contract, so an interrupted create leaves at most an untouched draft record without a contract, which the next create reuses. A record that went any further, or that cannot be read, keeps its id even when its contract is missing: `ari task --new` then takes the next free id and never replaces it.

Agents must not edit `.ari/tasks/*.json`, `.ari/config.json` or `.ari/knowledge/**` directly; hook adapters block those edits.

## Task contract

`ari task --new "<title>"` creates `.ari/tasks/<id>.md` with a template. The id is a slug of the title's first eight words, cut at a word boundary to at most 64 characters, with `-2`, `-3` and so on appended on collision.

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
| `pack` | Defaults to `config.pack`; must name a built-in or project pack, and the contract must declare a check for every check selection of the pack's stages |
| `scope` | Required, non-empty list of globs; the files the task may change. A glob matches files, so one with a trailing slash or an empty segment (`src/`, `src//a.ts`) is refused: use `src/**` |
| `lock` | Globs that must stay byte-identical from `start` onwards; each must match at least one file that git tracks or would track (escape `[ ] { } * ?` with a backslash) |
| `depends` | Task ids that must be `done` before `start` |
| `priority` | Optional: `critical`, `high`, `normal` or `low`; a contract without it counts as `normal`. It orders the ready tasks (see the lifecycle below) |
| `labels` | Optional list of labels that group tasks for `ari task --label`, such as `ticket:<system>:<id>`; each is non-empty, holds no whitespace and no comma, is at most 100 characters long and appears once, and a contract lists at most 20 |
| `criteria` | Required for every pack except `spike`; each has a unique `id`, `text`, and at least one existing check name |
| `checks` | Map of name to `{ run, expect, timeout }`; `expect` is `pass` (default), `fail` or `regression`; `timeout` in seconds defaults to `config.checkTimeoutSeconds`, and a value beyond the timer limit (about 24.8 days) means no practical limit |
| `invariants` | Commands that must exit 0 at every implementation gate |
| `budget.attempts` | Failed `ari done` calls allowed before the task blocks; defaults to 3 |

The front matter and project packs may not define a key twice in one mapping, in block or flow style and whatever quotes or escapes spell it: YAML keeps the last value, which hides the first one from a reviewer. Keys with a tag or an anchor, aliases and collections as keys, and the explicit `? key` form are refused for the same reason. Text that only looks like keys, such as a block scalar or a multi-line string, is left alone.

Paths under `.ari/` are always outside every scope check, and every check runs with the repository root as its working directory through `sh -c`.

`priority` and `labels` stay absent from the parsed contract when the front matter omits them, so a contract without them parses, hashes and orders exactly as before; every reader defaults them through `priorityOf` (`normal`) and `labelsOf` (none) in `domain/priority.ts`. The parser checks only the priority's value and that `labels` is a list of strings, so one bad label never makes a task unreadable, and `contractProblems` reports the content: a repeated, empty or over-long label, whitespace or a comma in one, and more than 20. Both keys belong in the contract before start, because the contract is frozen with them: a later change is a contract change that a person accepts, and a done task can never gain a label. They are not in the gates hash or the trust subject. Because the front matter's key list is strict, an older ari refuses a contract that uses either key, and `ari verify` parses every contract. A repository whose contracts use them therefore needs this ari everywhere a contract is read, in CI and in the global `ari` that the git hooks run, and once a done task carries either key there is no way back.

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
| `ari task <id> --ready` | draft | ready | Validates the contract and pack, and that `depends` names existing tasks without forming a cycle |
| `ari task <id> --start` | ready (a draft is made ready first) | active | Requires dependencies done and free of cycles, no active task in this worktree, the task not held by another worktree, no uncommitted changes outside `.ari/` (tracked changes, staged or not, also when skip-worktree or assume-unchanged hides them from git, and untracked files not ignored), and every `lock` glob matching a file. Records the base commit, the contract hash, the gates hash, the hashes of locked files and stage 0. Sets the worktree's active task under a lock in the common git directory (`<git-common-dir>/ari/locks/tasks.claim.lock`), checking both worktree conditions again under it, so two starts at the same time never hold one task twice or two tasks in one worktree |
| `ari task <id> --start` | active or blocked | unchanged | Adopts a task that no worktree holds (a fresh clone, a removed worktree, a deleted pointer): sets this worktree's active task and changes nothing in the record |
| `ari done` | active | active (next stage) or done | Evaluates the current stage's gates (below) |
| `ari approve <id> --contract --reason <text> [--onto <ref>]` | any but done | unchanged | Re-freezes the contract hash, the gates hash, the lock hashes and, for an active or blocked task, the current stage's test hashes; withdraws the current stage's approvals. Once stages have passed, the contract may only move to a pack that starts with the same stages. `--onto` (active or blocked only) moves the base to the merge base of `HEAD` and `<ref>`, after a rebase onto or a merge of upstream work. Records the reason, the hashes and any base move in history |
| `ari task <id> --block <question>` | active | blocked | Records the question for a person |
| `ari approve <id> --answer <text>` | blocked | active | Records the answer as a task note, already promoted, and as a `decision` knowledge entry, and resets attempts. The entry is written under the record's lock once the task is known to be blocked, and removed again if the record cannot be written, so a failed answer leaves no decision behind |
| `ari approve <id>` | active | unchanged | Records a person's approval for the current stage, the working tree it was given for (without `.ari/tasks/**` and `.ari/knowledge/**`) and the hashes of the stage's artifacts, which git may ignore; refuses a contract or gates that differ from the frozen ones; hook adapters refuse this command from agents |

`ari done` first checks that the contract hash and the gates hash still match the frozen ones; a change needs a person to accept it with `ari approve <id> --contract --reason <text>`, which is the only mode of `ari approve` that changes a contract's frozen state. The gates hash covers the stages and gates of the pack and the configuration that decides them: `testGlobs`, `regression` and `review` (with `review.argus`), and the configuration of the agent that `review.agent` names. A configuration without a review agent hashes as it did before review agents existed. A record from before this hash existed needs one accepted change, and verification fails a done task without it. The contract hash is the SHA-256 of the text with any byte order mark removed and line endings normalised to LF, as the parser reads it. On success it stores the stage evidence and advances; after the last stage the task is `done`, the active pointer is cleared and the task's journal is consolidated: its statistics (events by type, and `failedAttempts`, the failed attempts in the record's history) go into `journalStats` and the journal is deleted. `journalStats.foldedDigest` holds the first 48 bits of the SHA-256 of the journal's events as they were folded, so a fold of a journal that outlived it (a process that stopped between writing the record and deleting the journal) skips the events it already counted. On failure it stores the failed attempt, increments `attempts`, prints every failing gate with the tail of its output and exits 1; when `attempts` reaches the budget the task becomes `blocked` with the reason "attempt budget exhausted".

### Stage outcomes

An attempt is the budget for work that failed, so only a failure of the work spends one. `domain/outcomes.ts` sorts each failing gate into one class and the stage into one outcome:

| Failing gates | Stage outcome | `ari done` records |
|---|---|---|
| none | passed (`advanced` or `done`) | the stage evidence |
| any gate that judges the work (a check, the scope, an artifact, a `fail` verdict) | `failed` | an attempt and a `failed` event; a spent budget blocks the task |
| otherwise a valid `escalate` verdict | `blocked` | the question `The reviewer asks: <question>`, by `review:<agent>`, with no attempt |
| otherwise at least one gate that only a person passes (`approval`, or `review` falling back to one), the rest without a verdict | `waiting` | the result in `lastFailure`, with no attempt and no history event |
| only review gates without a verdict | `unavailable` | nothing |

The waiting state is derived, never stored as a status: a task waits while it is active, its `lastFailure` is for the current stage and holds only people's gates or gates without a verdict, at least one of them a person's, and neither an approval of the stage nor a note written outside an unattended run is newer than that result. Its time is read before the gates run, so a note written while they ran still re-opens the stage. `ari next` turns it into the `wait` action from the record and the pack alone, without the configuration, so session start, the suggest hook and the stop hook, which read the same, agree with it. A note that an agent writes while `ARI_RUN` is set records `"by": "run"` and never re-opens a waiting stage: otherwise an agent could talk itself past a person. Records without the field read as before.

`ari check` evaluates the same gates without recording an attempt or advancing, and says when the contract or the gates differ from the frozen ones. It records nothing about the task; inside a run, the run's ledger lists the review agents that it starts.

`ari next` prints exactly one next action, computed only from the records, contracts, packs and the active pointers of every worktree:

0. The task that this worktree holds, when its contract or record cannot be read or its pack no longer has its stage: a `fix` action for it, before anything else.
1. An active task in this worktree: its current stage instruction and the commands to run (`ari check`, `ari done`), or, when its stage waits for a person, the `wait` action with no command.
2. A blocked task in this worktree: show its question and `ari approve <id> --answer "<answer>"` for a person.
3. Otherwise the first active or blocked task that no worktree holds and whose pack still has its stage: `ari task <id> --start` to adopt it.
4. Otherwise the first `ready` task whose contract can start, whose dependencies are done and that no other worktree holds, ordered by effective priority, then dependency depth, then id: `ari task <id> --start`. A task's effective priority is the highest of its own and that of every `ready` or `draft` task that depends on it, directly or through other `ready` or `draft` tasks, so a `low` prerequisite of `critical` work goes first. It comes from a reverse walk over the dependency graph with a visited set for each start, so a cycle ends the walk; active, blocked and done tasks pass nothing on, because a task starts only when all its dependencies are done, and unknown or unreadable tasks are ignored. `ari run --all` orders its fresh ready tasks the same way, after the leases, from the branch's tip, where an uncommitted draft is absent.
5. Otherwise the first problem by task id, as a `fix` action: a contract or record that cannot be read; an active or blocked task that no worktree holds and whose pack no longer has its stage; or a `ready` task whose dependencies form a cycle or name an unknown task, or whose contract can no longer start, for example because a `lock` glob matches no file any more.
6. Otherwise the first `draft` task by effective priority, then id: `ari task <id> --start` after completing its contract; starting marks it ready first.
7. Otherwise: `ari task --new "<title>"`.

Step 3 keeps id order whatever the priorities: adopting is recovery. Steps 1 and 2 read only this worktree's task, so a broken contract elsewhere never hides them, and `ari task` reports unreadable tasks beside the valid ones instead of failing.

## Gates

| Gate | Passes when |
|---|---|
| `criteria` | Every criterion names at least one check and every named check exists |
| `checks` | Each selected check's exit status matches the stage expectation: `pass` means exit 0, `fail` means a non-zero exit status; a check that times out, is killed by a signal (exit status 129 to 159 when only a part of its command is), or cannot run (exit status 126 or 127, such as a missing command) matches neither. Selection is `all` or `criteria` (checks bound to criteria) or `expect:<value>` |
| `invariants` | Every invariant exits 0 |
| `scope` | Every file changed since the base commit (tracked changes, staged or not, plus untracked files not ignored) matches `scope`. Tracked files marked assume-unchanged or skip-worktree are compared too, edited or deleted, except for the paths that an enabled sparse checkout leaves out; a moved submodule counts even when its configuration ignores it |
| `locked` | Every file matching `lock` that git tracks or would track has the hash recorded at `start` (or at the last `amend`); ignored files are never hashed, a symbolic link is hashed as a link to its target, and a file reached through a directory that became a symbolic link counts as deleted |
| `tests-unchanged` | Files matching `config.testGlobs` inside `scope` are unchanged since the stage started (or since the last `amend`). Test files outside the scope are guarded by the scope gate, so every stage with `tests-unchanged` must also have `scope` |
| `regression` | For every check with `expect: regression`: it fails on the base commit with the task's test files applied, and passes on the working tree |
| `artifact` | The file at `path` (with `{id}` replaced by the task id) exists and has at least `minBytes` bytes (default 200). With `sections` it also has each listed level-2 section with a body, and with `traceable` its acceptance criteria are the contract's (see [Designs](#designs)) |
| `approval` | An approval for the current stage is recorded, and neither the working tree it was given for (`.ari/tasks/**` and `.ari/knowledge/**` aside) nor an artifact of the stage has changed since, also not while later gates of the stage ran |
| `review` | `config.review.command` exits 0, or the agent `config.review.agent` answers `pass` (see [Review agents](#review-agents)), and no later gate of the stage changes the working tree it looked at; when neither is configured, the same rule as `approval` holds |
| `command` | The pack's command exits 0 |

Gates run in pack order, and every gate that needs the changed files lists them when it runs, so a file written by an earlier check or invariant counts. Checks and invariants run sequentially in contract order with the configured timeout. Their stdout and stderr are captured, never inherited. Each runs in its own process group, which is killed once the command exits, so background processes it started never outlive it; an interrupted `ari` kills it too. They run without git's location variables (`GIT_DIR`, `GIT_INDEX_FILE`, `GIT_WORK_TREE` and the like), which git hooks export, so a check that creates its own repository never touches the project's. Evidence keeps the command, exit code, expectation, outcome, duration, the SHA-256 of the output and its last 60 lines (at most 8 KB).

The regression gate creates a detached worktree of the base commit in the system temporary directory, outside the repository, so module resolution there cannot reach the working tree's dependency directories. It copies the changed files that match `config.testGlobs` into it (regular files, and symbolic links as links; directories such as embedded repositories are skipped), replaces a file or a symbolic link of the base commit that is in their way, never writes or deletes through a symbolic link, deletes the ones the task deleted, runs `config.regression.setup` commands there, runs each regression check, and removes only that worktree, after checking that the administrative directory it is about to delete belongs to it. A check that cannot run there (exit status 126 or 127) or is killed by a signal fails the gate; any other failure that comes from the environment rather than from the bug still counts, and the base output tail is kept in the evidence so a reviewer can tell.

Each stage evidence entry also stores the tree hash of the working tree, computed before the gates run with a temporary index (`git add --all` then `git write-tree`) and excluding `.ari/tasks/*.json`. Ariadne compares contents instead of trusting what makes git skip a file: the index's cached file times, a file system monitor, the untracked cache and replacement refs (`git replace`) have no say in the tree hash or the changed files. Clean filters from the local git configuration do, because Git LFS and git-crypt depend on them, so a person who reviews a machine's results should review its filters too. A working tree that git cannot index, such as one holding an embedded repository without a commit, fails `ari done` before any check runs and records no attempt. The stop hook compares it with the current tree to know whether gates have passed since the last change. Inside an unattended run (`ARI_RUN` set) it never blocks, because the run settles the stage after the turn.

## Packs

A pack is an ordered list of stages. Each stage has a name, an instruction shown by `ari next`, and gates.

| Pack | Stages and gates |
|---|---|
| `basic` | **implement**: criteria, checks(criteria, pass), invariants, scope, locked |
| `sdlc` | **design**: artifact `.ari/designs/{id}.md`, approval → **implement**: criteria, checks(all, pass), invariants, scope, locked → **review**: review, checks(all, pass), invariants, scope, locked |
| `tdd` | **red**: criteria, checks(criteria, fail), scope → **green**: checks(all, pass), tests-unchanged, invariants, scope, locked → **refactor**: checks(all, pass), tests-unchanged, invariants, scope, locked |
| `bugfix` | **reproduce**: checks(expect:regression, fail), scope → **fix**: regression, checks(all, pass), invariants, scope, locked |
| `spec-driven` | **specify**: criteria, approval → **implement**: checks(all, pass), invariants, scope, locked |
| `refactor` | **refactor**: tests-unchanged, checks(all, pass), invariants, scope, locked |
| `spike` | **explore**: artifact `.ari/designs/{id}.md`, scope, locked |
| `feature` | **design**: artifact `.ari/designs/{id}.md` (sections, traceable), approval, scope → **implement**: criteria, checks(all, pass), invariants, scope, locked → **review**: review, checks(all, pass), invariants, scope, locked |

The stage decides what a check must do, not the contract: a check declared with `expect: fail` must still pass where its stage has `checks(all, pass)`. The declared expectation matters to the gates that select by it (`expect:<value>`, `regression`) and to replay for a check that the final gates did not run.

In `tests-unchanged`, "since the stage started" means since the previous stage's evidence, or since `start` for the first stage.

Spike findings live with the designs because every Markdown file in `.ari/knowledge/` must be a knowledge entry; `ari memory --sleep --apply` can promote them.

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

### Designs

A design is a Markdown file that a pack's `artifact` gate reads. `sdlc` and `spike` only ask that it exists and is long enough, which filler satisfies. The `feature` pack asks for structure, so that the design stage produces a document that can be reviewed:

```yaml
- kind: artifact
  path: ".ari/designs/{id}.md"
  sections: [Problem, Context, Options, Decision, Acceptance criteria, Scope, Risks and open questions]
  traceable: true
```

`sections` lists level-2 headings (`## Decision`, as ATX headings; closing hashes and trailing spaces do not matter, and case and runs of spaces are ignored when matching). Each must appear exactly once and have a body. A body is blank when nothing is left after removing whitespace and HTML comments, or when it still holds the template placeholder `TODO(ari): write this section`, so the unedited template fails on every section. Fenced code counts as content, and a heading inside a fence or inside a comment is not a heading. A comment that is never closed would hide the rest of the file, so it is reported by line. Everything that is wrong is listed in one gate result, each line saying what to do (`Fill the section 'Decision' in .ari/designs/x.md`), and the size check of `minBytes` combines with it.

`traceable: true` compares the ids under the section named `Acceptance criteria` with the contract. Its top-level bullets of the form `- AC-1: text` (outside code fences and comments) name the ids, and the set must be exactly the ids of the contract's criteria: every id missing from the design, every id the contract lacks and every id listed twice is reported. A pack that sets `traceable` must list `Acceptance criteria` in `sections`.

`ari task --new` writes `.ari/designs/<id>.md` from the design template when the chosen pack has an `artifact` gate with `sections`: the seven standard sections, each with a comment that says what belongs in it and the placeholder as its body (Context also tells the agent to list the knowledge entries it consulted by id), and any further section that the pack requires. It never overwrites a file that exists, and the JSON result and the text output name the file.

The design is checked while its stage runs. Once the stage has passed, `ari verify` does not read it again, so the design stage's evidence says that the design had the right shape and the right ids when it passed, not that it still does.

Approval binds the design as it does every artifact: `ari approve` records the hash of the design file, so any later edit of it, or of any file outside `.ari/tasks/` and `.ari/knowledge/`, withdraws the approval and the gate asks for a new one. The contract is frozen at `ari task <id> --start`; changing it afterwards, also after the design stage passed, makes `ari done` and `ari approve` refuse until a person accepts the change with `ari approve <id> --contract --reason <text>`, which withdraws the current stage's approvals.

What the check cannot prove: it reads structure, not meaning. A section with one sentence of nonsense passes, the text of a criterion in the design is not compared with the contract's (only the ids are), the knowledge entries that Context names are not looked up, and nothing says that the design is true of the code or that the code follows it. It makes the empty or forgotten design impossible and gives the approving person a document in a fixed shape, with the same criteria as the checks that will judge the implementation; the judgement stays with that person.

## Memory

| Tier | Where | Written by | Lifetime | In context |
|---|---|---|---|---|
| L0 journal | `<git-path>/ari/journal/<id>.jsonl` | hook adapters and `ari` itself | until the task is consolidated | last `config.context.journalTail` events |
| L1 task notes | `notes` in the task record | `ari note` | with the task | all notes of the task, newest first |
| L2 knowledge | `.ari/knowledge/<kid>.md` | `ari note --global`, `ari approve <id> --answer`, `ari memory --sleep --apply`, `ari memory --import --apply` | until archived | ranked, within budget |
| L2 local knowledge | `<git-common-dir>/ari/local/knowledge/<12 hex>.md` | `ari note --local`, `ari memory --import --apply` | until archived or the clone is removed | ranked with L2, marked as local |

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

### Two tiers of knowledge

Committed knowledge travels with the repository, so it must never hold a private fact. Local knowledge is the place for one: `ari note --local "<text>"` writes an entry in the committed format under the git common directory, which every worktree of the clone shares and git never tracks. Its id is `local:` and 12 hex digits of the text's hash, so the id names no private word and no committed id can clash with it. Readers take both tiers, and every text that shows a local entry marks it `(local: never copy into a committed file)`. The sleep pass never sees the local tier. The local tier keeps its own byte budget, `knowledge.maxBytes`, and `ari doctor` checks it.

One check, `domain/local-echo.ts`, decides whether a text repeats a local entry, and `services/privacy-guard.ts` runs it on every path that commits text. It is explainable rather than clever: the text is folded (NFKC, then every default-ignorable code point removed) and read as lower-case words, and an entry, active or archived, is echoed by its whole text when that spans at least 24 characters, by any run of 8 of its words spanning at least 40 characters, or by a distinctive token at token boundaries: an e-mail address, an IP address other than loopback, a URL with a path, port or user (and, when it has a path or port, the same address without its scheme, user, query or a leading `www.`, so a copy that changes or drops the scheme still holds it), a host followed by a path, a host under an internal suffix or of three or more labels with a digit, a hyphen or a public suffix, a run of 16 or more hex digits, or a base64-like run of 20 or more characters that mixes cases and digits, read without its `=` padding and also part by part between `/`, `_`, `-` and `+`, so a key after `NAME=`, inside a webhook path or after a vendor prefix still counts; key-like tokens need only letters and digits around them. Loopback, file names, member chains such as `task.record.status` or `this.logger.info` (a chain whose first part is a common code receiver such as `this`, `ctx`, `config` or `window` is code unless a URL or an address holds it or it ends in an internal suffix other than `.local`, so `config.corp.internal` stays a host name while `env.local` stays code), a dotted name followed by a number such as `items.length/2`, two-label public hosts and the reserved example hosts are not tokens, and a scheme and host alone count as the host, so a private entry that links to a public site's front page does not make the whole site private. A `local:` id in any case, and the 12 hex digits of an existing entry's id, count as citations. An exact copy of an entry of any length stays refused, as it was before; a shorter entry inside a longer text is not reported. A word run that a committed knowledge entry or the root `AGENTS.md` or `CLAUDE.md` also holds is exempt, so a convention can be written down in both tiers; tokens and ids never are. These texts are read at the task's base, for a write as for a gate (the active task's base, or HEAD when no task is active), never counting a checked file's own committed version, so an untracked file, a changed file, a file committed during the task or a knowledge entry's own older text exempts nothing. The index settles the exemption once, when it is built: it maps each entry's word runs to the entries, and each run (and each whole entry) that committed text holds to the committed files that hold it, so checking a text costs about its own length, never scans the committed text again, and leaves out a checked file's own copy by looking up who holds the run. Thresholds and token rules keep generic phrases quotable; what stays refused was filed as private by a person.

The guard refuses the writes: a task note, `ari note --global` and its scope, an answer and the decision entry it creates, a contract change's reason, a new task's title, labels and scope, a contract at ready, start and an accepted change, sleep proposal entries and committed import entries, which are also checked against the entries the same proposal keeps local. A refusal names the entry's id and the kind of echo, never the text, so the message itself leaks nothing new. The design gate checks the design, and every stage, after its gates, checks the designs, knowledge entries and contracts under `.ari/`, and the root `AGENTS.md` and `CLAUDE.md`, that changed since the base, putting what it finds on the scope gate, else the artifact gate, else the first gate, because the gates of a stage are frozen and evidence must name exactly them. The instruction files are checked because they are also exemption sources: a copy committed there would otherwise leak and make the same text quotable everywhere. For a file that existed at the base, the check reports only what the change added: it also checks the base version and leaves out each cited id the base already cited and each echo whose every match (the same kind of echo of the same entry with the same words) the base already held. Text committed before the task cannot be undone by the task, and reporting it would fail any unrelated edit to `AGENTS.md`, or ari's own archive of a committed entry, with no fix but deleting documented content. One `git ls-tree` and one `git cat-file --batch` read every base text the check needs, and one index serves every file, so the cost does not grow with the number of changed files.

Two paths redact instead of refusing. A block question is the one way an unattended agent reaches a person, so `ari task <id> --block` records it with `<local text>` and `<local id>` in place of what it held, and with the private data described below redacted, and says what it withheld. ari's own record text (gate summaries, details, check output tails, evidence, a reviewer's escalated question and the run queue's composed questions) passes through the same redaction before it is written, while the agent still sees the raw output. `ari done` redacts the gates before it takes the record lock, so the lock is held only to write. No local id reaches a task record: the journal's context events keep only committed ids, and every other text is redacted. A local entry file that cannot be parsed does not stop a redaction or a check: its body (without a front matter block) still counts as that entry's text, and ari warns once on stderr with the file's path; the commands that manage the tier, and the import, still refuse it.

The same paths also keep secrets and personal data out, which no person filed as private. `domain/privacy.ts` scans a text in one of two modes. The import of Claude Code's memory uses the import mode, which flags e-mail addresses, IP addresses, internal host names, tokens, home directory paths and phone numbers as before. Every committed write, gate and record redaction uses the commit mode, which folds each line first, as the local-copy check does, so an invisible character cannot split a token, and skips what reads as code in a committed design or note: a two-label internal host without a digit or hyphen (`guard.local`), an SSH remote's `git` user and an OpenSSH algorithm name (`…@openssh.com`), an address at a reserved example domain, and a home directory inside a relative path or a web URL. Both modes skip loopback, unspecified and documentation addresses, hosts under `cluster.local`, generic and service users such as `/home/node` and `/home/runner`, and placeholder users. A token is a known vendor shape (GitHub, GitLab, npm, Stripe, Google, Slack, Discord, AWS, SendGrid, PEM, OpenSSH and PGP private keys, JSON Web Tokens, `Bearer` values, credentials in a URL) or a secret written down: a name that ends with a secret keyword, assigned a value that is not a placeholder, a type, code, a version, a path or a count, or such a name followed by `is` or `was` and a value with a letter and a digit that does not read as a description: a size, or a name built from algorithm names, versions, numbers and words (`HS256-signed`, `base64url`, `v2-signed`), so `Spring2024-office` still counts. A value counts as a type or code only when the type name, or the chain of members, calls, indexes and generics, makes up the whole value, and never in quotes, so a password with punctuation is not mistaken for code. The rules are explicit lists rather than an entropy score, so a refusal can say exactly why, and the [command reference](reference.md#the-privacy-flags) lists them.

A write runs the local-copy check first and the scan only when that found nothing, so a text that repeats a local entry is still refused as a local copy and the hint points to the right fix. A flagged write fails with `PrivateDataRefused`, names the kinds and their lines and never the text, and has no override: the fix is to keep the fact in local knowledge or out of ari altogether. A contract lists the problem among its other problems, a sleep proposal among its problems, and the import keeps its own wording and mode, but folds the text first and scans each scope glob in the commit mode, so it is never weaker than `ari note --global`. The gates add one detail per flagged line of a file that holds no local copy, and the every-stage check counts only lines that the base version did not hold, for the same reason that it reports only added echoes. A block question and ari's own record text are redacted instead: each match becomes `<redacted KIND>`, a home directory prefix becomes `~`, only the value of an assignment, a `Bearer` header or URL credentials is replaced so the line stays readable, a private key block is replaced whole, even when an output tail starts inside it and its lines are indented, carry a log prefix or a timestamp, or sit on one line in a JSON string, and commands, exit codes and hashes are untouched, so evidence still replays. The redaction repeats until its result stops changing, so what it leaves scans clean and a second redaction changes nothing. The scan catches careless copies; it does not catch bare hex or base64 without a keyword, key lines in a tail that holds neither marker of their block, `~` and `/root` paths, hosts with public suffixes, values shaped like code, or a paraphrase.

The local tier is read under its lock, and a knowledge write holds that lock until its file is written, so an entry added meanwhile cannot slip past. Locks nest in one order: import, sleep, record, knowledge ids, local. Archiving does not lift the guard, because the text is still in the clone; deleting the entry's file does. Ids stay the unsalted hash of the text, because `ari memory --import --apply --dry-run` must name the ids an apply creates, so a local id is as private as its text. The guard catches careless copies, not a paraphrase, source files or commit messages.

### Importing Claude Code's auto memory

Where ari is installed, Claude Code's own memory is switched off, but what it already holds is often worth keeping. `ari memory --import` brings it over in one reviewed step without ever writing Claude Code's files. It finds the project's memory directory as Claude Code does, reads its Markdown files within fixed caps, and prints them as candidates with a content hash, a status, a suggested kind and tier and privacy flags. The bodies are untrusted text, so the document says to read them as data, and the text output fences them. An agent or a person writes a proposal outside the repository, keeping facts as entries with `"local": true` for private ones and rejecting the rest, and `ari memory --import --apply <file>` checks it whole: it refuses a committed entry whose text the privacy scan flags or that comes from a personal (`type: user`) file, a text that repeats an active entry of either tier, a committed entry that echoes or cites a local entry, active or archived, or an entry that the same proposal keeps local (see [Two tiers of knowledge](#two-tiers-of-knowledge)), and a proposal file that a commit could carry.

Each entry cites `claude-memory:<sha256>` of the file it came from, so a committed entry names the bytes but never the file. Decisions are recorded in an import ledger next to the local tier, clone-wide and never committed, and the status of a file comes from what the checkout holds first and the ledger second: a fresh clone sees committed imports by their sources, and an import made on another branch reads as `elsewhere` until its worktree is gone. `ari memory --import --undo` removes what one import created while it is unchanged, all or nothing. While Claude Code's auto memory is off and its project directory holds pending files, the session start, bare `ari`, `ari install` and `ari doctor` offer the import; a directory that serves other projects too is never offered.

Imported text stays quoted wherever an agent reads it: the context pack and `ari memory <id>` put it in a fence that its own backticks cannot close, and the brief puts it in one code span, so a line such as `Rules:` in an imported file cannot pass for ari's own.

### Reading memory as a person

Knowledge, notes and answers are written for agents, but a person who finishes a task or a project, or starts the next one, wants to see what is kept. `ari memory --browse` is an interactive browser for that, in ari itself rather than through an agent: a loop of core's `select`, `multiselect`, `text`, `confirm` and `note` over the knowledge entries (rules first, with filters for kind, status, tier, task and paths), a search, every task with its notes and answers, and this worktree's snapshots. It is a mode flag rather than what bare `ari memory` does on a terminal, so an agent harness that runs commands in a pseudo-terminal never meets a prompt it did not ask for; bare `ari memory` on a terminal points to it with one stderr line instead.

Every view has a form without prompts, and the browser shows exactly that form's text: `ari memory <id>`, `ari memory --notes <task>` and `ari memory --snapshots <id>`, so the two cannot drift. `ari memory --notes <task>` joins what ari keeps about a task, uncut: its notes with the index a sleep proposal names, its questions paired with the answers, the entries whose `sources` name it and the entries it used. The token-budgeted `ari context <id>` stays the agent's view. `--kind`, `--task`, `--path` and `--tier` give agents the browser's filters, such as the rules that apply to one file. The browser writes only through archive and unarchive, the same functions as the commands, and never offers a snapshot restore, which stays a person's command that agents' hooks refuse.

Stored text is untrusted: anyone who can push writes knowledge and notes, and some come from Claude Code's memory files. The text output of `ari memory`, `ari context` and the browser writes control and format characters as `\uXXXX`, as the trust prompt does, so an escape sequence or a bidirectional control in an entry cannot repaint or reorder the terminal. The pack's JSON, the session-start hook, the brief and `ari run`'s prompt keep the raw text, because they feed an agent or a file. Entries with an import source carry `(imported)` in every one-line summary too, so `ari memory --kind constraint --path <file>` never shows an imported constraint as one the repository wrote.

### Context pack

`ari context [id] --budget <tokens>` assembles the context for a task. Tokens are estimated as UTF-8 bytes divided by four. Sections are filled in a fixed order until the budget is spent:

1. Task header: id, title, pack, stage, stage instruction, status. Always included.
2. Contract: scope, lock, criteria with their checks, check commands and invariants. Always included; only its body is shortened, and only when that makes it shorter.
3. The last failed attempt: failing gates and output tails.
4. Active `constraint` and `decision` entries whose scope overlaps the task scope, or which have no scope, in rule order (below).
5. Task notes, newest first.
6. Other active entries ranked by relevance to the task (below).
7. The journal tail.

**Scope overlap.** Two scopes overlap when either is empty, when a file that git lists matches both, or when some path could match a glob of each, which ari decides without files: a task that creates `src/feature/**` gets the rules scoped to `src/**/*.ts` before the directory exists. `domain/scope-overlap.ts` keeps the old answers (equal globs, or one glob matching the other read as a path), expands braces (at most 16 alternatives per glob; a glob with more overlaps everything) and compares the globs segment by segment. `**` stands for any number of segments; a literal segment must be matched by the other glob's segment (`Bun.Glob`, with both put under the same parent directory, so that a segment such as `!*.ts` keeps the literal `!` it has inside a path instead of reading as a negated pattern); two wildcard segments meet unless their literal prefixes or literal suffixes contradict, so `a*.ts` and `b*.ts` are disjoint and `*.test.ts` and `*.ts` are not. A literal prefix or suffix stops at an unescaped `*`, `?`, `[`, `(`, `)`, `|`, `!`, `@` or `+`, and an escaped character is literal. A character class, from its `[` to its `]`, is one wildcard, read as Bun reads it: a `]` right after the `[` (or after a negating `!` or `^`) belongs to the class, and an escaped character inside it is literal. An extglob segment (one with an unescaped `(`, `)` or `|`, such as `@(app|lib)` or `!(legacy)`) meets every segment. Bun lets some constructs match a `/` and so cross segments. A segment holding one of them stands for any number of segments, like `**`: an extglob that holds `**` (`@(a|**)`), a negated class (`[!x]` or `[^x]`) and a class with a range that spans `/` (`[.-0]`). A glob with a `/` that is escaped or written inside a class or parentheses overlaps everything, and so does one where a segment with a `**` that is not the whole segment (`x**`) comes before a `**` segment, because Bun can then join the two (`x**/**/b` matches `xb`). The check errs toward overlap: it can show a rule that cannot apply, never hide one that can. The pack, `ari memory --path` and the sleep pass's overlapping decisions use the same check.

**Rule order.** Rules are ordered by how specific their scope is, then constraints before decisions, then the longer literal prefix (the number of literal leading segments), then relevance to the task (BM25 over the content terms below), then id. The specificity tiers are: a literal path; a glob whose first segment is literal and that has no `**` segment, or that has at least two literal leading segments (`src/*.ts`, `packages/ariadne/**`); any other glob (`src/**`, `*`, `**/*.ts`); no scope. A glob with braces counts per alternative, and an entry takes its best alternative among those that overlap the task scope, or among all of them when it overlaps only through a file. So when the budget cannot hold every rule, unscoped rules are left out before the rules scoped to the task's files, and among unscoped rules those that share no content term with the task go first, whatever their ids.

**Relevance.** The task's content terms are the tokens of its title, body and criteria that have at least three characters and are not on a fixed list of English function words in `domain/content-terms.ts`: articles, pronouns, prepositions, auxiliary and modal verbs such as `has`, `must` and `may`, and the stems that contractions leave, such as `don` and `isn`. The other entries are ranked by BM25 against those terms only, so an entry that shares only words such as "the", "a", "has", "must" or "don't" with the task scores 0. Entries whose scope is empty or overlaps the task's come first, by score and then id. An entry scoped elsewhere follows all of them, by score and then id, when it shares a content term with the task, and is left out when it shares none.

**Footer and budget.** When anything is left out, the pack ends with a line that counts what was omitted, per section. The rules part also names up to 10 left-out rules in rule order as code spans, then `and K more` for the rest, and says to read one with `ari memory <id>`. In JSON, `omitted` lists `{ section, count }` per section, and the rules entry also has `ids`: every left-out rule, in rule order. The room for the longest possible line (every candidate left out, the 10 longest rule ids) is reserved before anything else is added. The minimal pack is the task header, the contract (its body shortened only when that makes it shorter) and a footer that begins "Omitted because the task and contract fill the budget" and names no number, so it is the same at every budget. A pack is minimal when the header, the contract and the reserve exceed the budget. The minimal pack's footer can be longer than a few small items, so the whole pack can be the smaller one; then the whole pack takes the minimal pack's place, because it is no larger and carries more. So the pack at `--budget 1` is the smaller of the minimal pack and the whole pack, every budget that holds it gives a pack within the budget, and every smaller budget gives that same pack.

In JSON mode the result has the sections, the included knowledge ids, the omissions, the estimated tokens and the SHA-256 of the Markdown text. Every call appends a `context` event with the included ids to the journal, and `ari done` copies the ids used during the task into its record, so usage can be counted from tracked files on any clone.

### Sleep

`ari memory --sleep` consolidates memory. It runs automatically when a task reaches `done`, from the pre-compaction hook when it is due, on demand, and, when `config.knowledge.sleepOnStop` is set, when an agent stops. Every pass that changes something is logged in a ledger and can be undone.

The deterministic pass always runs:

1. **Prune.** For each `done` task with a journal, store journal statistics in its record (events by type, and `failedAttempts`) and delete the journal. `ari done` already does this for the task it finishes, and then runs the whole pass; that pass only warns when it fails, because the task is already done.
2. **Deduplicate.** Only exact duplicates are archived: an active `fact`, `pattern` or `gotcha` whose kind, normalised text (NFC, lower case, collapsed white space) and set of scope globs (order and repeats aside) equal those of an older active entry. The newer one is archived with `supersededBy` pointing at the older, which is credited with its uses. Characters are not meaning: "do not mock" and "do mock", the same rule for another package and a fact about another port are near duplicates, so the pass leaves them active and reports them as merge candidates for a judged proposal. `config.knowledge.duplicateSimilarity` is kept for compatibility: it is still accepted and validated (`mergeSimilarity` must not exceed it), but no longer changes what the pass archives.
3. **Decay.** A `fact`, `pattern` or `gotcha` entry that was not used by any of the last `config.knowledge.decayAfterTasks` (25) done tasks, and is older than those tasks, is archived. `constraint` and `decision` entries are never archived automatically.
4. **Budget.** While the active entries exceed `config.knowledge.maxBytes`, archive the eligible `fact`, `pattern` or `gotcha` entry with the lowest utility (uses in done tasks, then age, then id). When the active constraints and decisions alone exceed the budget, no amount of archiving can reach it, so this step archives nothing and the report carries `protectedBytes`, their byte count; a person then archives a constraint or decision, or raises the budget. Without that guard the step would archive every other entry and still miss the budget. `ari doctor`'s `knowledge size` warning names the same bytes and asks a person, since another pass would not help.

It then reports candidates that need judgement: clusters of active entries whose similarity reaches `config.knowledge.mergeSimilarity` (0.75), notes of done tasks not yet promoted, and pairs of active `decision` entries with overlapping scope (overlap as the [context pack](#context-pack) decides it, so two decisions about a directory without files count). A cluster names its `differences` when its entries disagree on what makes a merge risky: `negation` when their negation words differ (`not`, `no`, `never`, `nor`, `none`, `cannot`, `without`, `avoid` and words ending in `n't`, counted with repeats, after typographic apostrophes are folded; `cannot` and a word ending in `n't` count as the `not` they contract, so "do not" and "don't" agree), `numbers` when their sequences of numbers differ, and `scope` when their scope sets differ. The list is a hint for the agent that writes the proposal, not proof: "do A, not B" against "do B, not A" names no difference and is still never archived on its own.

`ari memory --sleep --apply <file>` applies an agent's proposal after validating it:

```json
{
  "merges": [{ "replace": ["kid-a", "kid-b"], "entry": { "kind": "pattern", "scope": [], "text": "..." } }],
  "promotions": [{ "task": "add-profile-inheritance", "notes": [0, 2], "entry": { "kind": "gotcha", "scope": [], "text": "..." } }],
  "archive": ["kid-c"],
  "reason": "Two tasks read the same install fact twice"
}
```

Every referenced id must exist and be active, every entry must respect the size limit and use a valid kind and valid globs, and `constraint` or `decision` entries can be archived or replaced only with `--force`. Nothing is written unless the whole proposal is valid and passes the rehearsal. Merged entries record `supersedes`, replaced entries are archived, and promoted notes are marked. The optional `reason` names what motivated the proposal, such as the task that tripped over stale knowledge; it is kept in the ledger and never in a knowledge file.

#### Budget on writes

The budget is held where it can be repaired. The pass trims facts, patterns and gotchas by utility, which is logged and can be undone, but it never archives a constraint or a decision. So a write is refused only for what the pass cannot fix:

- `ari note --global --kind constraint` or `decision` fails with `KnowledgeOverBudget` and writes nothing when the active committed constraints and decisions plus the new text would exceed `knowledge.maxBytes`. The sum and the write happen under the knowledge ids lock, so two concurrent notes cannot both take the last free bytes. The hint tells the agent to keep the rule as a task note, which a later sleep proposal can promote, and to ask a person to archive a constraint or decision or to raise the budget; when no task is active, so that no task note can hold the rule yet, it says so and puts asking a person first. It never tells an agent to archive entries itself, because a manual archive has no rehearsal and no utility order.
- A fact, pattern or gotcha is accepted whatever the total (`maxEntryBytes` still applies). The next pass archives the least-used, oldest unprotected entries until the total fits, so a new entry displaces an old unused one instead of being lost.
- `--sleep --apply` and its `--dry-run` refuse a proposal whose merged and promoted constraints and decisions would take the active ones past the budget and above what they held before; a proposal that adds facts, or shrinks protected bytes that are already over the budget, is allowed. `--import --apply` and its `--dry-run` refuse committed constraints and decisions that would take the committed ones past the budget.
- `ari approve <id> --answer` is a person's decision, so its decision entry is never refused for the budget, and unarchiving and the undo commands return to an earlier state; the next pass trims the unprotected entries or reports `protectedBytes`.

Each `ari run` worker checks against its own worktree's `.ari/knowledge/`, so parallel tasks can each use the same free bytes, and their merged branches can exceed the budget until the next pass trims it or reports `protectedBytes`.

#### Rehearsal

Before `--apply` writes anything, ari simulates the proposal against the last `config.knowledge.rehearsalTasks` (10) done tasks. Every entry that such a task used (the ids in its record's `knowledgeUsed`) and that was active, or had an active successor through `supersededBy` or `supersedes`, must still be so afterwards. Merging an entry into a new one keeps it; archiving it does not. Otherwise the apply is refused with the entry and the tasks that used it, and nothing is written, unless `--force` is given, which also lifts the protection of `constraint` and `decision` entries. An entry that was already lost before the proposal is not held against it. `0` switches the rehearsal off, and with fewer done tasks than the window all of them count.

It is the deterministic counterpart of keeping a consolidated entry only when it does not lose what worked: it proves that no entry in recent use disappears, not that a merged text is any good, which stays the proposing agent's job. The deterministic pass has no rehearsal of its own: a duplicate keeps its active original, decay retires only entries that none of the last `config.knowledge.decayAfterTasks` tasks used, and only the byte budget, a hard cap by design, can retire an entry that recent tasks used.

#### Dry run

`ari memory --sleep --dry-run`, `ari memory --sleep --apply <file> --dry-run` and `ari memory --sleep --undo [<id>] --dry-run` run every check, including the validation and the rehearsal, and print what would change: the entries created (with the ids they would get), replaced by a merge or archived, each with a diff of its file, the journals that would be pruned and the notes that would be promoted. They write nothing: no knowledge file, record, journal or ledger entry. The preview of a pass folds the journals into the records in memory first, so it archives exactly what the real pass would.

#### Ledger

Every deterministic pass that pruned a journal or archived an entry, every `--apply` and every undo writes one JSON entry to `<git-path>/ari/sleep/<timestamp>.json`, such as `20261202T101530123Z.json`; a second entry in the same millisecond gets `-2`. Ids follow the order of writing: an entry's id always sorts after every id already in the ledger, so when the clock reads earlier than the newest entry (a clock set back, or a command that read the clock before it waited for the lock) the entry takes the newest entry's time with the next suffix, and its `at` keeps what the clock read. It is written atomically with mode 0600, under a lock that makes the sleep operations of a worktree take turns. It holds:

- what was pruned: the task and the number of journal events;
- what was archived: the reason (`duplicate`, `decay`, `budget`, `merge` or `proposal`), the successor, the original file's content with its SHA-256 and the SHA-256 of the file afterwards;
- what was created: the origin (a `merge` of which entries, or a `promotion` of which notes of which task) and the SHA-256 of its file;
- the notes promoted, the SHA-256 of the proposal file, the proposal's `reason` and whether `--force` was used.

Entries are never rewritten; an undo is an entry of its own. A pass that pruned nothing and archived nothing writes no entry and reports `ledger: null`, so the hooks, which run often, add nothing while nothing changes. A pass and an `--apply` write their entry before they change any file, with the hashes that the files will have. When one stops half way, for example because a task record stays locked, the command fails with `SleepInterrupted` and names the entry, and `ari memory --sleep --undo <id>` reverses what it did change: a file it had not reached yet still has its old hash and is left alone. A pass that archived nothing has nothing to undo, so its hint is to run the command again; the journals it pruned stay pruned. The ledger lives in the worktree's git directory and is not tracked, like the journal.

The ledger keeps the newest 200 entries (`SLEEP_LEDGER_KEEP`). Once a pass, an `--apply` or an undo has done its work and written its entry, and while it still holds the sleep lock, it deletes the oldest entries beyond 200, ordered by the timestamp ids in their file names, without reading them, so a damaged old entry cannot block a write; the entry it just wrote is never one of them. Pruning sits after the work and never between the entry and the work, so an entry is never published for work that did not run. A deletion that fails leaves the file and adds a line to the optional `warnings` of the report, which `ari memory --sleep` and the hooks print on stderr, and never fails the command; the next entry tries again. Because ids follow the order of writing, an undo entry always sorts after the entry it undoes, so retention removes a target before its undo, and an undo entry whose target is gone is harmless. A reader that does not hold the sleep lock (`ari memory --sleep --undo --dry-run`, the resume of `ari install`) can list an entry that retention in another process deletes before the read; it skips an entry whose file is gone, as if it had not been listed.

#### Undo

`ari memory --sleep --undo [<id>]` undoes one ledger entry: the given one, or the latest that changed knowledge and was not undone yet. It writes the archived files back byte for byte from the ledger, deletes the files the entry created and marks the notes it promoted as unpromoted again. It does so only for files still as the entry left them (same SHA-256). If any file was edited, deleted or archived again since, nothing at all is changed, and the error names the file with a hint; this is the same promise as `ari uninstall`. A file that was already given back by hand counts as done. `ari memory <id> --unarchive` gives back a single archived entry in the same way, from the ledger when it still holds the entry's original bytes, and otherwise by marking the entry active; it also works for entries archived with `ari memory <id> --archive`.

Undo reaches only the entries that the ledger still keeps, the newest 200: an older id fails with `The sleep ledger has no entry`, and `--unarchive` of an entry whose pass was removed marks it active instead of giving back its original bytes. Earlier versions of ari wrote an entry for every pass, also one that changed nothing. Retention does not read entries, so those count toward the 200 like any other: in a clone that holds 200 or more of them, the first entry written after an upgrade removes the older entries, the last one that changed knowledge among them. Undo what you want undone before you upgrade.

`ari memory <id> --archive` and `--unarchive` of a committed entry, and the same actions in the memory browser, read the entry, check it and write it while they hold the sleep lock, so they never interleave with a pass, an apply or an undo of the same worktree, and an edit made while one waited for the lock is what it reads. When another live process holds the lock past its 10-second deadline they fail with `Another ari process is still changing the sleep ledger` and change nothing. Local entries keep the local tier's lock. Locks still nest in the order that [Two tiers of knowledge](#two-tiers-of-knowledge) gives.

Journals that a pass deleted cannot come back: undoing a pass lists them and leaves them deleted, and pruning stays out of undo.

#### Due

`sleepDue` (`services/sleep-due.ts`) is a pure function from facts to an answer. Sleep is due when a done task still has a journal, the active knowledge exceeds `config.knowledge.maxBytes`, or there is a candidate backlog (merge clusters, unpromoted notes of done tasks, overlapping decisions). `ari memory --sleep --if-due` runs the pass only then, and otherwise says that nothing is due and exits 0.

#### At the end of a turn

`config.knowledge.sleepOnStop` (default `false`) makes the `stop` event run the pass. It runs only after the stop was allowed, never while ari still blocks the agent, and only when the pass has work of its own: a done task has a journal, or the active knowledge exceeds the budget. A candidate backlog needs an agent's judgement, so it does not trigger a pass, and the check skips the search for candidates, so an ordinary stop stays cheap. If the pass fails, the hook writes a warning and allows, like the other events that do not decide permissions.

The `pre-compact` event follows the same rule: after its snapshot and the compact event, it runs the pass only when a done task has a journal or the active knowledge exceeds the budget. Neither hook runs a pass while `ari run` drives the agent (`ARI_RUN` is set): every worker of a run has a worktree of its own, and a pass there would archive entries on a task's branch, where the edits of parallel workers conflict. `ari run` already skips the pass at the end of a task, so memory consolidates after the run, at the next `ari done`, stop or compaction outside a run, or when a person runs `ari memory --sleep`, which still works inside a run.

#### What is borrowed

| Idea | Here |
|---|---|
| Consolidation after an awake phase (the sleep framework) | The journal is written while tasks run; `ari memory --sleep` folds it into the records (`journalStats`, `knowledgeUsed`) and then merges and archives knowledge |
| Pruning after consolidation (the sleep framework) | A journal is deleted only after it has been folded into its record; entries are archived, never deleted |
| Rehearsal before trusting a consolidated entry | The rehearsal replays the usage records of recent done tasks against the proposal and refuses a change that loses an entry they used |
| Small, localised edits that name the failure behind them (weight-space programming) | Each edit touches one entry file and carries its reason: a duplicate of an older entry, unused by the last N tasks, over budget, or the proposal's `reason` |
| A change is kept only if it does not make things worse | The rehearsal, with `--force` as the deliberate override |
| Everything is logged and can be reverted | The ledger, which logs every change and keeps its newest 200 entries, `ari memory --sleep --undo` and `ari memory <id> --unarchive` |

What is not borrowed: weight updates (nothing is trained, since memory is plain files that are read into a context), and synthetic dreaming (the rehearsal replays what real tasks used and generates nothing).

Sources: [The SLEEP framework](https://research.google/blog/the-sleep-framework-a-new-way-for-llms-to-retain-knowledge-in-continual-learning/) (Google Research; the paper is arXiv 2606.03979, cited at the top of this document) and [Weight-space programming](https://rikiyat.github.io/blog/weight-space-programming/). The second source says nothing about agent memory; the mapping of its small, explained and logged edits onto knowledge entries is this project's own.

### Snapshots

`ari memory --snapshot` saves the plan and the context pack of a task, so that an agent whose context was reset or compacted can read back what it knew, and a person can see how the plan evolved. It keeps the discipline of the sleep ledger: entries under the git path, written atomically under a lock, never rewritten, validated when read, restored byte for byte, `--dry-run` for the restore, and everything that changes files is logged. The id, the file name and the rule for two entries in the same millisecond (`-2`) are the sleep ledger's, from the same code.

#### What is captured

One entry, `<git-path>/ari/snapshots/<timestamp>.json`, holds:

- the id, the time, the task, the optional `--reason` and the trigger: `manual`, `pre-compact`, `approve` or `stage`;
- the contract's text and its SHA-256, and the record's pack, stage (index and name) and status;
- the bytes, with their SHA-256, of every file that an `artifact` gate names in any stage of the task's pack, when the file exists: for `sdlc` and `spike` that is `.ari/designs/<id>.md`. A file that is a symbolic link, lies behind one, is not a regular file or is larger than 1 MiB is left out, and the command says so;
- the task's notes;
- the context pack as `ari context` renders it at `config.context.budget`: its Markdown, SHA-256, the ids of the knowledge entries in it and its token estimate.

An entry never holds environment values, credentials or command output. The context pack is the one place where output could get in, so a snapshot renders it without the output tail of failed checks (the failure keeps each gate's summary and details), and building it does not append the `context` journal event that `ari context` appends, so a snapshot never counts as a task's use of a knowledge entry. The commands in the journal tail appear as `ari context` shows them. A snapshot is a local file in the git directory, like the journal, and is not tracked; it is written with mode 0600, because its context pack can hold local knowledge, and the write clears the group and other bits of `<git-path>/ari/snapshots/`.

When the latest `save` entry of the task has the same contract hash, stage, status, design hashes, notes and context pack hash, nothing is written and the command says which entry is still current. Only the latest entry counts, so going back to an earlier version of a design saves again. The context pack includes the journal tail, so an edit or a tool call that an agent hook journaled counts as a change.

#### When it is taken

By hand, `ari memory --snapshot [--task <id>] [--reason <text>]` (the active task by default). Automatically, when `config.snapshots.auto` is on (the default):

| Trigger | When |
|---|---|
| `pre-compact` | The `pre-compact` hook event, first, before the compaction is journaled and before the sleep pass (which runs only when it is due, and never inside `ari run`), so the pack is what the agent knew. Inside a run the snapshot is still saved. It runs inside the hook's existing time limit and saves the task that this worktree holds (active or blocked); with none, there is nothing to save |
| `approve` | After `ari approve` recorded an approval, so the design is kept as it was approved |
| `stage` | When `ari done` advances to the next stage, not when it finishes the task: a done task's plan is final, and a restore refuses it |

An automatic snapshot is best effort and never decides anything. When it fails (the directory cannot be written, an entry or the pack cannot be read), the hook writes a warning to stderr and allows, like the other events that do not decide permissions, and `ari approve` and `ari done` write the warning to stderr and finish as they would have: the exit code and the result are unchanged. A snapshot that was written adds an optional `snapshot` field with its id to the result of `ari approve` and `ari done` (and a line to their text); without one, those results are as they were. `ari memory --snapshot` itself fails like any command.

`config.snapshots.keep` (default 25) bounds the entries per task, counting saves and restores. After a write, the oldest entries beyond the limit are deleted, and the ids of the deleted entries are recorded in the `pruned` list of the entry that caused it. An entry that a restore just used is never the one it prunes. Neither setting is part of the gates hash.

#### Restore

`ari memory --restore <id> [--dry-run]` writes the design files of a `save` entry back, byte for byte, and prints the context pack that the entry saved. Only a file whose current bytes differ is written, a missing one is created, and no file is deleted. It refuses, changing nothing, when:

- the entry's text does not match a stated SHA-256 (a hand-edited entry);
- the task is `done`;
- the contract's hash is not the entry's (the message asks a person to accept the change with `ari approve <id> --contract --reason <text>`: restoring a design over a contract it was not written for would leave them out of step);
- the entry names a file that is not exactly an artifact path of the task's pack. An entry whose path would leave the repository, or is absolute, cannot even be read: it is reported as unreadable;
- a file to write, or a directory above it, is a symbolic link, or the file is not a regular file.

Restore writes only under `.ari/designs/`. A pack may name an artifact elsewhere; the snapshot holds it, and the restore lists it as not restored and leaves it alone. It never touches a task record, a contract, knowledge, the journal or the rest of the working tree; the only bytes it can replace are those of the design files, and it keeps them (see below). An approval covers the exact bytes it was given for, so restoring different bytes makes an approval of the stage invalid: the command says so, and a human runs `ari approve` again after reviewing the restored file.

A restore that wrote files is itself an entry (`kind: "restore"`), with the id of the snapshot it restored and, for each file, the bytes it replaced (`null` for a file that did not exist) and the hash it wrote. That is how an overwritten design can be found again, with `ari memory --snapshots <id> --json`. There is no command that undoes a restore; the log is there to be read.

A restore compares the files twice: once before it waits for the snapshot lock, to refuse a symbolic link early and to answer a `--dry-run`, and again inside the lock, where it decides what to write. So a design that changed while it waited (an edit, or another restore) is compared as it is then: its current bytes are what the entry logs as replaced, and when nothing differs any more the restore writes nothing, logs no entry and reports the file as unchanged with `ledger: null`.

`ari memory --snapshots [--task <id>]` prints the entries oldest first and the entries it cannot read, and `ari memory --snapshots <id>` prints the plan summary and the saved context pack, with the integrity problems of an entry whose text does not match its hashes. `--json` gives everything. Every entry is validated with the same strictness as the sleep ledger, and `ari doctor` warns about an entry that cannot be read or is not intact, and about a directory that cannot be written.

#### How it differs from sleep

| | Sleep | Snapshots |
|---|---|---|
| Subject | Project knowledge, and journals | One task's plan and context pack |
| Written | By a pass, an `--apply` or an undo | By hand, before a compaction, after an approval and at a stage change |
| What it changes | Knowledge files, records (notes, journal statistics) and journals | Nothing, apart from design files when a person restores one |
| Undo | `ari memory --sleep --undo`, for files still as the entry left them | None; a restore keeps the bytes it replaced |
| Scope | Shared by every worktree through tracked files | The worktree's git directory, untracked |

`ari uninstall` leaves the snapshots alone, with the rest of the state under the git directory, and so does `ari memory --sleep`.

### Replay

`ari verify --replay [--since <ref>]` re-runs the checks of every `done` task whose scope matches a file changed since the reference (default `HEAD~1`). Each check must do what the task's final evidence expected of it; a check that the final gates did not run must meet its declared expectation, and a regression check must pass. It reports each task that no longer passes, with the knowledge entries that cite it as a source, and exits 1 when any task regressed.

## Unattended runs

`ari run --all` is a queue over `ari run`'s loop. It reads the tasks, packs and configuration committed at the tip of the integration branch (`run.branch`, default `ari/integration`), never the launch checkout's working tree, and gives every ready task its own worktree under `run.worktrees` on the branch `ari/task/<id>`. A finished task is committed with the user's hooks, rebased onto the branch, verified again on the combined tree when anything changed, and the branch moves forward only by a compare-and-swap that `run/branch.json` records, so ari notices any move it did not make. Only people merge the branch; ari never pushes, fetches or touches the launch checkout's branch, index or files.

State that must outlive a crash is a file with a pid and a start token, never a held lock: `run/lock.json` for the run, and a lease per task in `run/tasks/`. A process group is signalled only while its leader still has the recorded start token, so after a crash the next run stops what it can prove it started and leaves everything else alone, listing it under `kept` or `leftover`. A lease names the one process that owns its task, and every change of owner happens in one hold of the lease's lock with the read that justifies it: recovery writes the current run into every lease whose owner is dead, and a lease whose owner still lives is adopted (`recovered` kind `adopted`): the run starts no agent for it, waits for that process and then settles the task from its worktree. A task's record lock is always taken before a run lock file, and no lock is held across an `await`. Task worktrees are removed without `--force`, so uncommitted work is never thrown away.

A cause that belongs to one task (a turn that timed out or crashed) leaves that task `unavailable` and the queue goes on; two runs in a row block the task for a person. A cause that is not task-specific (the agent cannot start, or two tasks fail in one run) stops the queue. Runs skip the automatic sleep pass, both at the end of a task and in the stop and pre-compaction hooks of their agents: consolidation is a person's or CI's step after integrating, because the worktrees that the queue removes would otherwise each consolidate alone. The full rules are in [the command reference](reference.md#unattended-runs).

### Parallel workers

With `--workers` or `run.workers` above 1, `ari run --all` becomes a supervisor of child processes of the same binary: each runs `ari run --task <id> --json` in its task's worktree, so a task runs the same loop whether it runs alone or beside others, and a crash of one child or of the supervisor loses at most that process. A child recognises its parent through the lease (its owner is the child's parent pid, with the start token that `lock.json` records too) and takes the lease over in worker mode; every other `ari run` in that worktree refuses with `RunInProgress` while the owner lives. The supervisor alone integrates, writes the report and decides what starts: two tasks run at once only when the static prefixes of their scope and lock globs do not meet, which errs towards running tasks one after another, because a task may create files that no glob of the other matches yet. A child's stdout and stderr go to private files under `run/workers/<run>/`, never to the supervisor's terminal, so the report on stdout stays the only document.

| Crash | What is left | What the next step is |
| --- | --- | --- |
| a child dies | a lease whose owner is dead, perhaps a live agent group | the supervisor takes the lease back at once, stops only a group it can prove, reports the task `skipped` and goes on; the next run resumes the task without spending an attempt |
| the supervisor dies | live children that own their leases, a stale `lock.json` | the next `ari run --all` takes over the lock, adopts every live child and integrates each task once its child ends |
| the supervisor dies before a child's handshake | a child whose parent is gone | the child takes the dead owner's lease over and is adopted, or refuses with `RunInProgress` when the next run's recovery owns the lease first |
| the supervisor is interrupted | children that are told to stop | SIGTERM to every child, 15 seconds, then SIGKILL; the report says `interrupted` and the next run resumes each task |

### Watching for new work

`ari run --all --watch` keeps the queue going without a shell loop. It is a foreground process that a person starts and stops, not a daemon: it holds no state of its own between passes, and every pass is an ordinary run, a child `ari run --all --json` of the same executable. Because each pass's process exits, its leases name a dead owner afterwards, exactly as after a run a person started, so a person's own `ari run --all` or `ari run --task <id>` recovers them as usual instead of adopting the watch, and the queue's guarantees hold by construction. Running passes in the watch's own process would leave every lease it touched owned by a living process, and holding one lock across passes would stop a person from integrating their own fix meanwhile.

Between passes the watch polls a signature over the refs and files that the pick order and recovery read: the launch `HEAD` (the merge base with `run.branch` while the branch has diverged), the branch's commit, the lease files, every worktree's active pointer and, for each leased worktree, its `HEAD`, task branch, configuration, packs, contract, record and trust state. A pass that did work is compared with the signature read before it, so its own changes buy one follow-up pass that also sees what a person did meanwhile; a pass that did no work is compared with the signature read after it, which absorbs recovery's rewrite of lease owners. Tasks that ended `unavailable` alone wait 15 minutes, though unrelated passes retry them too, because every pass of the queue does. Refusals that a person can clear are retried every interval, three failed passes in a row or a queue that stopped end the watch, and only the newest 20 reports are kept, so a watch writes no report while nothing changes. The full rules are in [the command reference](reference.md#watching-for-new-work).

### Run ledger

Every `ari run` appends one JSON line per event to `run/turns/<run>.jsonl`: a `launch` before each agent process starts, an `exit` after its group was stopped and its output read, and a `settled` after each settle. The output of each process goes to its own log in `run/logs/<run>/`, numbered per task in the order of the launches. A JSON Lines file costs the same to append to however long the run is, and a reader can follow a live run.

An append is not an atomic replace, so the file follows one rule instead: every write takes `run/locks/turns.lock`, takes no other lock inside it and never waits on anything else while it holds it; when the file does not end in a newline, the writer writes one first, then the whole line in one write call. A writer that died half way thus damages only its own line, and readers skip any line that does not parse or match its schema. The process number comes from the same lock hold that appends the `launch`, so numbers stay unique whichever process writes: the run, or an agent's own `ari done`, `ari check` or `ari review`, which records its review agents only when `ARI_RUN` names a run whose file holds an open task turn of that task, so a value that someone sets cannot point a write elsewhere.

ari reads the agents' output through pipes, so text mode looks as before while JSON mode keeps stdout for the document, and it stops reading 5 seconds after the agent's group has ended, because a process that left the group can hold a pipe open. Usage comes only from parsers that `run.usage` names for task agents, outside the trust subject and the frozen gates, and never changes an outcome.

### Notifications

An unattended run exists so that nobody watches it, so the moments that need a person must reach one. ari does not choose the channel: `run.notify` names a command that gets one JSON event on stdin when a task enters a state that a person resolves (`waiting`, `blocked`, `integration`, `leftover`, `unavailable`), when a task is integrated, and when the run ends `finished` or `failed`. A script turns that into a desktop notification, a chat message or a mail through a stable, versioned schema; a feed file alone would only move the watching elsewhere.

The queue's `record`, the one place that writes a task's outcome into the report, queues a task event when the outcome differs from the last one recorded for the task in this run; the recovery at run start, which settles leases without `record`, queues one when a lease's state changes. Every run starts with an empty report, and invalid contracts, retried `unavailable` leases and repeated rebase conflicts give the same entry on every run, so an event whose task and outcome equal the newest earlier report is dropped and `skipped` is never sent. Events go out at the points where the loops would otherwise wait on an agent: the top of every one-worker pass, after each task start, before the supervisor waits for its next worker, and in the run's end after the final state is set and before the report is saved. An interrupt sends nothing.

The command is a configuration command like the others: it starts through `runTrustedProcess`, so `run.notify` is in the trust record, with a minimal environment plus the variables it names, in the main checkout, with its group reaped and a timeout from 1 to 60 seconds. It runs in the foreground of the step that queued the event, because a notifier left in the background would outlive the step that started it. Its output goes only to `run/logs/<run>/notify.log`, appended and private, and its starts never enter the turns file, which records agents. A failure never changes an outcome: each cause (a trust refusal, a command that cannot start, a non-zero exit, a timeout) adds at most one warning to the report per run, and the check at each start never prompts, because the run settled trust before it took the lock. The event carries absolute paths and the untrusted `reason` text of agents' questions and git's output, so whatever the command sends to another service carries both.

## Verification

`ari verify` re-evaluates the reproducible gates of done tasks on the current tree: checks, invariants, locked files and scope against the recorded base. A task fails verification when an outcome differs from its evidence or when a done task has no evidence.

Scope covers the working tree since the base for a task that is unfinished, or done but not committed. For a committed done task it ends at the first commit whose record carries the task's final stage evidence, so later record edits such as notes or promotions do not widen it, and it starts where that history allows:

- With `--base`, for a task that `<ref>` does not contain yet, at the base commit, or at the merge base with `<ref>` when the base is older. When a rebase removed the base commit from the history, at the merge base or the nearest commit that finished another verified task.
- Otherwise at the base commit, counting only files that also changed between the commit before the task's start event and its finish; after a squash merge or a rebase, which remove the base commit, the latter alone.
- A shallow clone that misses the base commit fails the gate and asks for the full history.

The record itself must be plausible as well: one evidence entry per passed stage of the pack, with that stage's name and gates; no failing gate or check; and, for a done task, an unchanged contract and final check and invariant commands that match it. A done task whose record or contract is damaged, that has a record without a contract, or that has no frozen gates hash, fails. For an unfinished task, checks that a stage expected to fail are not run again, since the next stage makes them pass.

- `ari verify --base <ref>` verifies tasks whose record changed between `<ref>` and `HEAD`, and done tasks whose contract did; this is the CI mode.
- `ari verify --all` verifies every done task. A task that finished under other gates (its recorded gates hash differs, because its pack or the gate configuration changed since) is compared with the pack and configuration of its finishing commit; `--base` always compares with today's. When neither matches the recorded hash, the record must still hold passing evidence of every reproducible gate kind that the finishing commit's pack has and of every check it requires with the contract's command, and all of it is re-evaluated.
- Without either it verifies the active task's last evidence and done tasks with an uncommitted change to their record or contract, including a deleted or damaged one.

`ari scope [--staged]` checks the active task's scope only; it is the pre-commit hook. Without an active task it passes unless `config.requireTask` is true.

## Integration

`ari install` sets up the layers below in one guided step. It is a thin orchestration over the per-layer installers: a pure planner turns the detected state and the answers into an ordered list of targets, every target is first applied to an in-memory copy of the files it touches (so a failure that can be predicted writes nothing), and only then do the installers write, in a fixed order, stopping at the first failure. Each layer keeps its own command for scripts and repairs.

Around `ari install` sit three commands that share its detection, so they cannot disagree with it:

- `ari doctor` reads the same state and the same self-check, adds the checks that only matter later (trust, receipts against their files, agent binaries, tasks, temporary leftovers, the sleep signal) and writes nothing. Every warning names the command that fixes it.
- `ari install --check` plans as `--dry-run` does, runs the self-check on what is current and exits 1 when a file would change or a check fails, which is the one line a pipeline needs.
- `ari uninstall` is the mirror. The per-layer uninstallers decide from a file's text and its receipt, and write through a file view that is the disk or an in-memory overlay, so `--dry-run` previews the same decision, also for two layers that share a file (Gemini CLI's hooks and the MCP server entry that ari 0.7 put beside them). It removes the layers in the reverse order of install, so each receipt still matches the file that it was made for and the original bytes come back. It never touches `.ari/`, the `AGENTS.md` block, routing, the state under the git directory or the trust record, and lists them with the way to remove each.

After a run, `ari install` prints, and puts in `--json`, how to undo each row (`undo`) and how to get back to work (`resume`, built from the tasks and the sleep ledger that are really there).

| Layer | Works with | Provided by |
|---|---|---|
| Instructions | every agent that reads `AGENTS.md` | `ari install` writes a managed block between `<!-- ari:begin -->` and `<!-- ari:end -->` |
| Self-description | every agent with a shell | `ari --help --json` |
| Git hooks | every agent and person | `ari install --git-hooks`: `pre-commit` runs `ari scope --staged`, `pre-push` runs `ari verify` |
| CI | everything merged | `ari verify --base <ref>` as a required check |
| Agent hooks | agents with lifecycle hooks | `ari install --agent <name> --hooks`; the agent calls `ari hook <name> <event>` |
| Headless runs | agents with a non-interactive mode | `ari agents add <preset>`, then `ari run`, with `routing` choosing the agent per stage |
| Review agents | agents with a read-only mode | `ari review`, and `review.agent` for the `review` gate |

Hook adapters translate each agent's payload into six normalised events and translate the decision back:

| Event | Decision |
|---|---|
| `before-edit` | Deny a path outside the active task's scope, inside `lock`, under `.ari/` (except contracts and designs, which include spike findings), or in the parts of `.git` that hold hooks, configuration, refs and ari's state |
| `before-shell` | Deny `ari approve` (every mode), `ari memory --restore`, `ari uninstall`, the older people-only `ari trust`, `ari amend`, `ari resolve`, `ari hooks uninstall` and `ari snapshot restore`, and a commit that skips git hooks; deny a plain write that `before-edit` would deny; ask when a command that ari does not resolve mentions `.ari/` or a locked file; allow everything else ([Security](#security)) |
| `after-tool` | Append a journal event; never blocks |
| `stop` | Block while the active task's current stage has no passing evidence for the current tree, telling the agent to run `ari done`; never block twice in a row for the same tree. With `config.knowledge.sleepOnStop`, run the sleep pass when the stop is allowed and the pass has work, never inside `ari run` ([Sleep](#sleep)) |
| `pre-compact` | Save a snapshot of the active task ([Snapshots](#snapshots)), then run the deterministic sleep pass when it has work, never inside `ari run`; a failure of either only warns |
| `session-start` | Print the context pack or, with no active task, the session brief ([below](#the-session-brief)), then the next action, four fixed rules and four fixed memory lines ([The session start](#the-session-start)) |

Without an active task, `before-edit` and `before-shell` only protect ari's own state, and the other events allow; `session-start` then prints the brief with the fixed parts. When ari cannot decide (an unreadable project or payload, an error, or 20 seconds without an answer), `before-edit` and `before-shell` fail closed: they deny or ask. The other events allow and write a warning to stderr.

`ari uninstall --agent <name> --hooks` restores the settings file that `ari install` found, when nothing has changed it since. Otherwise it removes only ari's handlers, and a settings key that ari added only while the receipt lists it and it still holds ari's value. `ari uninstall --mcp --skills` keeps the same promise for the server entries and skills that ari 0.7 wrote, and no installer replaces an entry or a file that ari did not write. An agent cannot take its own guardrails away: the shell hook denies `ari uninstall`, and no agent hook path calls an installer.

For Claude Code the hooks come with `"autoMemoryEnabled": false` in `.claude/settings.json`. ari is meant to be the agent's one memory where it is installed; Claude Code's own memory (`MEMORY.md` per project) would keep a second, unreviewed copy of what the agent learns, outside the gates and the privacy rule. ari adds the key only when it is absent and records it, so a person's own value always wins and uninstall takes out only what ari put there. `ari doctor` reports what it can see of the result (the environment variable and the three settings files), and the README says that a committed setting reaches every person who opens the repository in Claude Code.

ari 0.7 also reached agents through an MCP server and seven skills. Every tool called the function that the matching command calls, and what the skills taught is in the `AGENTS.md` block and the session start, so both channels went in 0.8: one channel, the hooks with the CLI, is one thing to keep correct. The `mcp`, `skills` and `setup` commands are retired: they exit 2 with the way forward, and a small `legacy` module reads and removes, but never writes, what 0.7 installed. It reads Claude Code's state file (`~/.claude.json`) to name a server that a person added there, and never edits it.

Adapters only exist for agents whose hook protocol is documented; others use the instruction, git and CI layers.

`ari run [--agent <name>] [--model <model>] [--task <id>]` drives a task headlessly: it starts the task when needed, sends the agent the context pack and the current instruction, waits for it to exit, runs `ari done` (unless the agent ran it during the turn, whose result then counts), and repeats with the failure report until the task ends `done`, `blocked`, `waiting` or `unavailable`. Before every turn it reads the task's state in a fixed order: a done or blocked task ends the run; a contract or gates changed after they were frozen end it `waiting` for a contract change, before any turn; a stage that a person approved after it waited is settled without a turn; a waiting stage ends the run `waiting` for an approval; notes that a person added since the stage waited buy one more turn; otherwise the agent works. Every turn is bounded by the agent's `timeoutSeconds`, else `run.turnTimeoutSeconds` (default 3600). A turn that timed out is settled in a success-only mode that records only results which spend no attempt, so half-done work is never charged as a failure, and a turn that changed nothing after a non-zero exit is silent. A silent turn and a stage whose reviewer gave no verdict are faults: ari waits `run.retryDelaySeconds` (default 60) and tries again, up to `run.retries` (default 2, at most 10) faults in a row, and then ends the run `unavailable`, having recorded nothing for them. Without `--agent`, `config.routing` chooses the agent and model for each stage, so one agent can write the failing tests of a `tdd` task and another make them pass; ari checks every agent the run may use before it starts the task. The agent runs in its own process group without a terminal; an interrupted `ari run` sends that group SIGTERM, then SIGKILL after five seconds, and records nothing. After every turn, also one that ended on its limit, ari sends what is left of the group SIGTERM and waits up to ten seconds for it to empty before SIGKILL, so that an `ari done` the agent started can stop its own reviewer and remove its copy. Every prompt ends with a fixed block (in [the command reference](reference.md#ari-run---agent-name---model-model---task-id-json)) that tells the agent that nobody watches, that it works only inside the task's scope and edits the contract only when the stage asks for it, how to block for a person and that ari runs `ari done` itself. A run sets `ARI_RUN` to its id in every task agent's environment, never a reviewer's, and the people-only commands (`ari approve` in every mode, `ari memory --restore`, `ari uninstall`) and `ari run` itself refuse with `InsideRun` while it is set, so an agent without hooks still cannot approve its own stage; session start prints the unattended rules then. The agent command comes from `config.agents.<name>.command`, an argument array in which `{prompt}` and `{model}` are replaced in one pass, so a `{model}` or `{prompt}` that the prompt itself holds stays as it is; `modelFlag` passes a model to a command without `{model}`, and the agent's environment is a small base set plus the variables that `env` names (`inheritEnv: true` passes everything). Ariadne never adds permission-bypass flags, and `ari agents add` writes each preset's least-privilege, non-interactive flags.

### The session start

`session-start` is the one channel that reaches every agent at every start, and Claude Code skips `AGENTS.md` whenever a `CLAUDE.md` hides it, so the hook carries what an agent must know: the context pack or the brief, the next action of `ari next` with its commands, four fixed rules (scope, `ari check` before `ari done`, the commands that only people run, which are `ari approve` and `ari memory --restore`, and `ari task <id> --block` when stuck) and four fixed lines on memory (search knowledge before deciding, `ari note` and its kinds, snapshots before a risky change and a design approval and after a reset, and private facts only in `ari note --local` because `.ari/tasks/` and `.ari/knowledge/` are committed). While Claude Code's auto memory holds files that ari has not imported, an `Import:` part follows them, except inside an unattended run. The parts are built independently, and an error in the first two leaves only that part out, with a stderr line; the fixed parts are constants, so the answer is never empty where ari is installed. A blocked task gets a `Wait:` line that names the person's command instead of `Run:`, and so does a stage that waits for a person's approval; no `Run:` line names a people-only command. Inside an unattended run (`ARI_RUN` set) the rules are the unattended variant: nobody reads the session, the agent works only on the active task, ari runs `ari done` itself, and the agent blocks with a question when it needs a person. `docs/reference.md` gives the exact text.

### The session brief

A session often starts where no task is active: a fresh clone, a finished task, a new worktree. Printing nothing there leaves the agent to guess which work exists and which rules hold, so `session-start` prints a short brief: the tasks that can be worked on (active ones by id, then ready ones in the order of step 4 of `ari next`, which applies dependency depth even where no task declares a priority), the latest snapshot of an active task and the project's `constraint` and `decision` entries that have no scope (the ones that bind every task). Everything is read from the task records, the knowledge store and the snapshot ledger; nothing is generated, so the brief is the same for the same files.

It is bounded on purpose. `context.briefBytes` (default 2000) caps it, whole lines are kept in a fixed priority (tasks, then the snapshot line, then the rules by id) and what does not fit is counted in a closing line instead of being cut in the middle. The brief is advice for the first minute: `ari next`, `ari context` and `ari memory --snapshots <id>` give the detail, and the gates decide as always. It does a bounded amount of work, too: it reads the task records and knowledge entries once and at most the newest 40 snapshot entries, so it ends far inside the 20 seconds that a hook has. It adds no way to write anything, and it fails open like the other events that do not decide: an unreadable part is left out with a warning on stderr. `hooks.brief` turns it off, and the session start then holds only the fixed parts.

### Review agents

A review agent judges a change without being able to change it. `ari review` and the `review` gate with `config.review.agent`:

1. hash the working tree, as the evidence does, and commit that tree on top of the task's base with a fixed identity, without moving a ref or touching the index;
2. check the commit out in a temporary detached worktree outside the repository, as the regression gate does, and remove it on success, failure and interrupts; there, give what would configure an agent the suffix `.ari-withheld`, leave `.env` and `.env.*` files out, put the base version of the instruction files, the package manager and runtime settings files and the imported files that the change touches back under their names, and hash this prepared copy;
3. run the agent's `reviewCommand` (or `command`) there, while the directory is a git repository of its own, in its own process group, with the contract, the changed files and their diff since the base in the prompt, and `timeoutSeconds` or `checkTimeoutSeconds` as the limit;
4. accept exactly one JSON object, bare or as the only fenced block, of the form `{ "verdict": "pass" | "fail" | "escalate", "question"?, "findings": [{ "severity", "file", "line", "summary" }] }`, validated strictly: `escalate` needs a non-empty `question`, and no other verdict may carry one;
5. give the copy its worktree link back, then hash it and the real working tree again, and compare the copy with the prepared one. Both hashes of the copy run without inherited git location variables and with the copy as their work tree, so they describe the copy wherever ari was started from.

An agent CLI loads settings, hooks, MCP servers and instructions from its working directory, and a reviewer's configuration must not come from what it reviews. ari therefore prepares the directory instead of relying on flags, so the same holds for every review command, including one that a configuration stored before. The files are renamed rather than deleted: the reviewer can still read them, other files can still be understood, and the diff needs no special case. `.env` files, and every file whose name starts with `.env.`, are the exception and are left out, because they hold secrets rather than anything to review, and a new name would take them out of reach of a rule that denies `.env` by name. The same rule that keeps the base version of a touched instruction file applies to the files that choose what a package manager, a runtime or a version manager starts from the working directory (`.npmrc`, `.yarnrc`, `.yarnrc.yml`, `bunfig.toml`, `.tool-versions`, `mise.toml` and `.mise.toml`), because a launcher that starts a reviewer reads them there. Preparing the copy must neither run a filter program nor write what a filter decrypted into the object database of the repository, so every git command that checks the copy out, prepares it or hashes it runs with each configured filter driver switched off, whichever attributes file selects the driver: the names come from `git config`, and a name that cannot be passed on a command line (it has an `=` or a line break) stops the review with `ReviewCopyFilterName`. Every file in the copy therefore holds what git stores for it. A renamed file is also checked out again from what git stores for it, and the `.gitattributes` files above a file that goes back into a renamed directory stay in place, so that no conversion that matches only the new name can change what git stores. The git commands that prepare and hash the copy name it as their work tree: with `extensions.worktreeConfig`, a `core.worktree` of the repository also applies to a linked worktree and would point them at your own files. The hashes of your working tree before and after the review run without git hooks too, because they write an index. Every git command of ari (the cleanup of the worktree included), the argus commands and the agent also look programs up only through the absolute entries of `PATH`, so a relative entry such as `bin` names nothing during a review, in the copy or in your repository. The temporary directory must lie outside the repository, because a CLI also reads configuration and instructions from the parent directories of its working directory; otherwise the review stops with `ReviewCopyInsideRepository`. User-level MCP servers and hooks run with the copy as their working directory, which is why the `claude` review preset starts no MCP server from your user settings. Instructions can import other files, so the rule for touched instruction files follows `@path` imports, except an import whose last path part is `.gitattributes`: that file stays as the change has it, because git applies the attributes of the copy from it and a second version would change what git stores. In a linked worktree a CLI can take project settings and project trust from the main checkout, so for the run the directory is a repository that only borrows the objects and repeats the names of the branches, tags and remote-tracking branches, which configure nothing. The link comes back before the copy is hashed, so that the repository's own git configuration (filters, line endings) applies to both hashes and nothing that the agent wrote to its git configuration does. [The command reference](reference.md#what-the-review-copy-holds) lists the names.

The review fails closed. A non-zero exit, a timeout, more than 1 MiB of output, an answer of any other shape, a `pass` with a critical or major finding, a changed file in the copy and a changed working tree all fail it, and `problems` says why. The gate tells two kinds of failure apart. A `fail` verdict, or a `pass` with a critical or major finding, judges the work ("the review agent <name> failed the change") and spends an attempt. Every other reason means that no verdict came ("the review agent <name> gave no verdict"): the reviewer, not the work, failed, so `ari done` records nothing and reports `unavailable`. A valid `escalate` verdict blocks the task with the reviewer's question, because the change depends on a decision that only a person can make. The prompt carries the people's answers to the task's earlier blocks under "## People's answers", so a reviewer that asked once does not ask again.

An unchanged tree keeps its verdict. A reviewer is a sampled model, and asking it again about the same change until it says `pass` would turn the budget into a lottery. So when the stage's last failure holds a review gate that failed on a verdict, and since then the tree (task records aside) has not changed, the reviewer's command is the same and no history event has been added, the gate reuses that result with the detail "the tree has not changed since the review at <at>; that verdict stands" instead of starting the reviewer. An answered block, an accepted contract or an approval is such an event, and a changed file outside the task records or a new review command starts the reviewer again. A result without a verdict is never reused, and `ari review`, which records nothing, always asks. The gate keeps the findings as its details and the agent's run as a check named `review:<agent>` in the evidence; `ari review` records nothing. The review commands of the `claude`, `codex` and `gemini` presets are read-only on their own (`--tools Read,Grep,Glob` with `--permission-mode dontAsk` and `--strict-mcp-config`, `--sandbox read-only`, `--approval-mode plan`). The `opencode` preset has no review command and offers the task role only: OpenCode 2.5.1 refuses the `plan` agent's edit tools outside `~/.opencode/plan/`, but allows its shell and subagents by default and lets a user-level `permission` allow edits, and OpenCode has no flag that changes that. A preset must not hand out a reviewer that only the user's own configuration makes read-only, so ari refuses `--role review`, `--role both` and `--review-agent opencode`; an OpenCode reviewer that a person writes by hand is their choice. The copy and the tree hashes catch an agent that writes in the copy or the working tree, whichever preset or configuration it came from.

### Argus candidates as review evidence

Argus is a separate tool that asks a decision model structured questions about code, and its flags are candidates for a person or an agent to check, not defects. `review.argus` lets a review agent see the candidates that touch the files of the task, as one labelled section of the prompt between the list of changed files and the diff. It is evidence and not a gate, for three reasons. A model's flag is a probability and not a finding, so a gate on it would fail changes for noise or pass them on a model's silence. The review's fail-closed rules already decide on what the agent reports, and an input that can only add context cannot weaken them: the section changes the prompt and nothing else, and a missing or broken argus gives exactly the review that existed before. And argus is optional, so a gate would make the workflow depend on its availability.

The two tools share no code. Ariadne starts `argus run --dry-run --json` (mode `cached`: only the answers in argus's cache, no model request, no credentials) or `argus run --limit N --only <changed files> --json` (mode `run`), reads the compact index that argus prints and keeps the flagged answers whose file is in the change; a changed file that argus could not parse, which its index lists under `skipped`, becomes a warning instead of a silent gap. Everything about that process follows the rules for configuration commands: it starts through the same guard as agents (`review.argus` is in the trust record), it gets a minimal environment (the base set and the endpoint URL variables `TYPESAFE_API_URL`, `CLEF_API_URL` and `CLEF_FLASH_API_URL`; only the `argus run` step also gets the model keys and the Cloudflare credentials by name), and it times out with its process group. The review stays fail closed on the one thing that argus could break: it hashes the working tree before argus starts and after it has finished, refuses an argus config whose state would land inside the repository without being ignored by git, and stops if the tree differs.

What is sent where. In `cached` mode nothing leaves the machine: argus reads its cache. In `run` mode argus sends the source and context of the changed files that have no cached answer to the model endpoint (TypeSafe, Cloudflare, or the `TYPESAFE_API_URL`, `CLEF_API_URL` or `CLEF_FLASH_API_URL` that you set), with your key; `ari review` says so before it starts, and `limit` bounds the requests. The review agent then receives the candidates (path, line, target, question, answer, confidence) in its prompt, so they go wherever the review prompt goes, to the agent's provider. Candidates are cut to `maxBytes` and each field to one line of at most 120 characters, so a hostile identifier cannot add a heading or an instruction to the prompt.

Argus's verdict import takes a verdict per candidate, and a review's findings (a file, a line and a summary) are not that: mapping one onto the other would guess, and a guessed `confirmed` or `false_positive` would settle a candidate that nobody checked. So the candidates stay evidence unless you opt in with `review.argus.verdicts`, and even then ari imports only what the reviewer states for a named candidate. Opting in changes three things and nothing else. The evidence comes from `argus report create --only <changed files>`, whose snapshot and verdict template give every candidate its review ID from Argus itself, so ari never derives an identity; the section numbers each candidate with a short prefix of that ID and asks for an optional `candidates` array of `{ id, verdict, rationale }`; and once the review has run cleanly ari fills the template with the entries that survive its strict reading and runs `argus report verify`. A malformed entry, an unknown ID, an ID that is answered twice and a reviewer that did not run cleanly send nothing, and a candidate that nobody answered stays blank. The array is read after the verdict and cannot reach it, so a review that passed still passes and one that failed still fails whatever the array says. Argus's own validation decides what is saved; its rejection is a warning, and the review's result and exit status are not changed by it. Nothing new leaves the machine: neither the snapshot nor the import makes a model request, and neither gets a credential. The answers record no additional evidence files, which is the honest limit of what a reviewer in a temporary copy can attest.

## Configuration

```json
{
  "pack": "basic",
  "requireTask": false,
  "checkTimeoutSeconds": 300,
  "testGlobs": [
    "**/*.test.*", "**/*.spec.*", "**/*_test.*", "**/*-test.{js,cjs,mjs,ts,cts,mts}", "**/test-*.{js,cjs,mjs,ts,cts,mts}",
    "**/test.{js,cjs,mjs,ts,cts,mts}", "**/test_*.py", "**/test/**", "**/tests/**", "**/__tests__/**"
  ],
  "regression": { "setup": [] },
  "review": { "command": null },
  "context": { "budget": 6000, "journalTail": 20, "briefBytes": 2000 },
  "hooks": { "brief": true },
  "knowledge": { "maxEntryBytes": 1200, "maxBytes": 60000, "decayAfterTasks": 25, "duplicateSimilarity": 0.95, "mergeSimilarity": 0.75, "rehearsalTasks": 10, "sleepOnStop": false },
  "snapshots": { "auto": true, "keep": 25 },
  "agents": {},
  "routing": { "default": null, "stages": {}, "review": null }
}
```

`run` is optional and `ari install` does not write it: `{ "turnTimeoutSeconds": 3600, "retries": 2, "retryDelaySeconds": 60 }` are its defaults. `run.turnTimeoutSeconds` bounds a turn of an agent without its own `timeoutSeconds`, `run.retries` (0 to 10) is how many faults in a row a run retries and `run.retryDelaySeconds` the wait before each. It only tunes `ari run`, so it is outside the gates hash and the trust digest and can be added while tasks are started. A long task raises `run.turnTimeoutSeconds`; `timeoutSeconds` on the agent that `review.agent` names would change the frozen gates of every started task and the trust digest. An older ari rejects a configuration with `run`, and a task record holding a note with `"by": "run"`, which an agent writes during a run, so upgrade every copy, CI included, before the first `ari run`.

`testGlobs` match files, so a glob with a trailing slash or an empty segment is refused, as in a contract's `scope`.

The `knowledge` section only tunes memory. It is not part of the gates hash, so changing it, `rehearsalTasks` and `sleepOnStop` included, never invalidates a started or finished task. `context.briefBytes` and `hooks.brief` tune the [session brief](#the-session-brief) and are outside the gates hash and the trust digest. `snapshots` is outside the gates hash too: `auto` (default `true`) turns the automatic snapshots on or off, and `keep` (default 25) is the number of entries kept per task ([Snapshots](#snapshots)).

`review` takes either `command` or `agent` (with an optional `model`), never both, and optionally `argus` (see [Argus candidates as review evidence](#argus-candidates-as-review-evidence)). Each entry of `agents` has a `command` and optionally `reviewCommand`, `model`, `modelFlag`, `env` (variable names, never values), `inheritEnv`, `timeoutSeconds` and `roles` (`task`, `review`; default `task`). `routing.default`, `routing.stages.<stage>` and `routing.review` take `"<agent>"`, `"<agent>:<model>"` or `{ "agent", "model" }`. Every agent that `routing` or `review.agent` names must exist and have the role it is used for; [the command reference](reference.md#agent-configuration) describes each key.

## Security

Committed memory is guarded: every note, answer, contract, task title and knowledge entry that ari writes, and every design and changed `.ari` or instruction file that the gates check, is scanned for local knowledge and, in the commit mode, for secrets and personal data, and refused with `LocalCopyRefused` or `PrivateDataRefused` ([Memory](#memory) and the [command reference](reference.md#secrets-and-personal-data)). Block questions and ari's own record text are redacted instead, so a failing check that prints a token or a key leaves only `<redacted token>` in the committed record.

The state that stays in the clone is private to its user: the journals (which hold the shell commands that agents ran), the sleep ledger (the original bytes of archived entries) and the snapshots (context packs with local knowledge) are files of mode 0600 in directories whose group and other bits ari clears on every write ([Files](#files)), like the local tier, the import ledger and the run logs.

The `checks` and `invariants` of a task contract are shell commands from the repository, with the same trust as package scripts. Ariadne runs them with the repository root as the working directory and the caller's environment without git's location variables, captures their output, and never prints environment values. The commands that `.ari/config.json` and the project packs define (`agents`, `review.command`, `review.argus`, `regression.setup`, `run.setup`, `run.notify` and `command` gates) need more: a [trust record](#trust-in-the-commands-of-ari) on this machine. The [security policy](https://github.com/r5n-labs/clis/blob/develop/SECURITY.md) lists what each package runs and sends, and how to report a vulnerability.

Agent commands in `config.agents` are configuration commands too. Ariadne never adds permission-bypass flags to them. An agent gets only a small base set of variables (`HOME`, `PATH` and the locale, terminal and `XDG_*` ones) plus the variables its `env` names, so a token in your shell reaches an agent only when you name it; `inheritEnv: true` is the explicit choice to pass everything, and the gates hash of the review agent covers it. `ari agents list` shows the names alone. A review agent runs in a temporary copy, and its verdict counts only when neither the copy nor the working tree changed. The decisions that only a person makes are `ari approve` in its four modes (a stage approval, `--answer`, `--contract` and `--config`) and `ari memory --restore`, which writes designs back over what a person may have approved. The session-start rules and the `AGENTS.md` block name them as commands that people run, the texts that agents read ask a person to accept a changed contract instead of telling the agent to, and the shell hook denies them ([below](#what-the-shell-hook-is-for)).

### Trust in the commands of .ari

A repository that you only cloned decides what `.ari/config.json` and `.ari/packs/` contain. Without a further step, `ari run` or `ari done` there would run the commands they define. Ariadne asks for trust once per machine, as direnv does for an `.envrc`:

- **What is pinned.** The SHA-256 of the canonicalised executable part of the configuration: every `agents` entry with all its keys, `review.command`, `review.argus`, `regression.setup`, `run.setup` and `run.notify` when they are set, and the `command` gates of the project packs, with the real path of the repository's root as the key. Routing, the default pack, `testGlobs`, timeouts and the remaining settings only choose among pinned commands, so they stay outside it; a model name that routing, `review.model` or `--model` supplies fills the pinned `{model}` or follows the pinned `modelFlag`. The record is the file `~/.ari/trust/<sha256 of the path>.json` (mode 0600; `HOME` moves it), and a record that cannot be read or names another path counts as no trust.
- **Where it is enforced.** At the points where a configuration command starts: `runAgentProcess` for agents (`ari run`, `ari review` and the review gate with `review.agent`), `runTrustedProcess`, which they share and through which argus and `run.notify` start, and the one function through which `regression.setup`, `review.command` and the command gates of project packs run. Both call the same guard. `ari run` and `ari review` also ask before they start a task or make a snapshot, so a refusal changes nothing.
- **The decision.** `ARI_TRUST_CONFIG=1` (exactly `1`) in the environment; else a record that matches; else the prompt of a terminal, whose default is no and which lists every command first; else `Exit` with the tag `ConfigNotTrusted` and a hint that names `ari approve --config` and the variable. A refusal comes before the process starts, so it records no attempt and no journal entry.
- **What a person reads.** The prompt and the text of `ari approve --config` list the commands through one function, which says under each agent command how a model name is added to it, and writes control, format and line or paragraph separator characters as `\uXXXX` escapes, keeps newlines and tabs, and indents the further lines of a command under its entry. `--json` and the digest use the strings as the configuration holds them.
- **What it leaves alone.** Everything that starts no configuration command: reading commands, `ari verify` and `ari verify --replay` (which only re-run contract checks), the git hooks, the agent hooks, and `ari check` and `ari done` for stages whose gates only run checks and invariants. A configuration that starts no command (`not-required`) never needs a record.
- **Carried through ari's own edits.** `ari install`, `ari agents add` and `ari agents remove` write the configuration themselves. When it was trusted, or started no command, before the edit, they record the result; when it brought commands that nobody trusted, they record nothing, so an edit of ari's cannot launder a hostile configuration.

Limits. Contract `checks` and `invariants` run with package-script trust and are not part of the record: a task contract is code that the repository ships, like a `package.json` script. The record does not stop an agent that you started from editing files; it makes ari refuse to run configuration commands that changed afterwards. `ARI_TRUST_CONFIG` is not passed to an agent with a minimal environment, so an `ari` that such an agent starts needs the record. The shell hook denies `ari approve --config` to agents, but it is early feedback and does not resolve shell code, so the record is the check that decides, not the hook.

### What the shell hook is for

The `before-shell` hook is early feedback for common mistakes. It reads a command as text and does not run or resolve shell code, so an agent can get past it. `ari done`, `ari verify`, the git hooks and CI decide: they compare the files themselves, however they were changed.

The hook applies these rules in order:

1. Deny a command in which `ari approve` (every mode), `ari memory` with `--restore` or `--restore=<id>`, `ari uninstall`, the people-only commands of older ari versions (`ari trust`, `ari amend`, `ari resolve`, `ari hooks uninstall`, `ari snapshot restore`, which an older binary reached through a package runner still accepts), `git commit --no-verify` (`-n`) or another `core.hooksPath` appears as words, also inside quoted strings, substitutions and here-documents, when the command runs in an ari project or a word of it is a path in one.
2. Deny a plain write to ari's state, a locked file or a file outside the scope, with the reason that `before-edit` gives. A plain write is a simple command made of literal words: a redirection, `rm`, `rmdir`, `mv`, `cp`, `ln`, `touch`, `tee`, `truncate`, `mkdir`, `dd of=`, `sed -i`, `perl -pi`, `git checkout -- <path>`, `git restore`, `git rm` or `git mv`. Paths resolve against the working directory, or against the directory after a leading `cd <dir> &&` chain. `/dev/stdout`, `/dev/stderr` and descriptors 1 and 2 are the command's own streams and are not checked. A file that git ignores may be written outside the scope, and `mkdir` may make any directory in which the scope can hold a file. Removing or restoring a directory that holds a protected file is denied, whether or not that file would change: name the paths instead.
3. Ask when the command mentions `.ari` or the path of a locked file, and also holds a write that rule 2 did not resolve: a redirection whose file rule 2 could not locate, such as a relative one after `pushd`, `cd -`, `cd "$X"` or inside a subshell `( … )`, or a word that can write: a command of the list above, `sh -c`, `python -c`, `node -e`, `perl -e`, `eval`, `xargs`, or `find` with `-exec` or `-delete`. The literal arguments of a command that reads, commits or sends text, such as `cat`, `grep`, `git commit` or `gh`, do not count, and neither does a message that it gets as `"$(cat <<'EOF' …)"`. Agents without an ask decision deny instead.
4. Allow everything else.

Outside these rules, the hook does not analyse:

- variables, globs, braces, `~`, arithmetic and the results of substitutions;
- code in strings and here-documents for a shell or an interpreter (apart from rule 1), scripts, functions, aliases, and what a package script or `make` runs;
- a relative path after any other change of directory (rule 3 asks when such a command mentions `.ari` or a locked file), `cp -t`, and paths that a command reads from a file or from stdin;
- the file behind a descriptor path: a write to `/dev/stdin` or `/dev/fd/<n>` other than 1 and 2 is left to rule 3, and nothing checks a file that the command line redirected into descriptor 1 or 2;
- every program that rule 2 does not name, such as `patch`, `rsync`, `install`, `tar`, `curl -o`, `awk`, formatters and code generators;
- every other git command, such as `git apply`, `git stash`, `git reset`, `git clean` or `git checkout <branch>`;
- `ari` or `git` under another name.
