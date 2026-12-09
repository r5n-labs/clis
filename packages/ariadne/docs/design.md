# Ariadne design

Ariadne (`ari`) gives coding agents a thread through a task: a contract that says what "done" means, gates that the CLI evaluates itself, and a memory that stays small as a project grows. It works with any agent that can run a shell command, and with humans.

## Principles

1. **The CLI decides when work is done.** An agent never closes a task by describing it. `ari done` runs the contract's checks, compares the diff with the declared scope and records evidence. CI can replay that evidence.
2. **Authority lives in git and CI, not in the agent harness.** Agent hooks give early feedback. Git hooks and `ari verify` in CI enforce the same rules for every agent and every person.
3. **Methodologies are data.** SDLC, TDD, bugfix, spec-driven, refactor, spike and feature are packs of stages built from a small set of gates. A project can add its own packs.
4. **Memory is tiered by how often it changes,** after the sleep framework (Behrouz et al., "Language Models Need Sleep", arXiv 2606.03979): a fast scratch journal, task notes, and slow project knowledge. Consolidation runs before the fast tier is discarded, prunes what was consolidated, and keeps only what earns its place.
5. **Small and fast.** No daemon, no long-running server, no database. Every command is one short process that reads plain files; `ari mcp serve` is a stdio process that an agent starts and that ends with it. Output is deterministic: the same state produces the same bytes.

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
| `<git-path>/ari/locks/<id>.lock` | no | `ari` | Held while one `ari` process updates the record; a lock whose process is gone is broken. `sleep.ledger.lock` makes sleep passes, applies and undos of this worktree take turns, and `snapshots.lock` does the same for snapshots |
| `<git-path>/ari/sleep/<timestamp>.json` | no | `ari` | Sleep ledger: one entry for every sleep pass, `--apply` and undo ([Sleep](#sleep)) |
| `<git-path>/ari/snapshots/<timestamp>.json` | no | `ari` | Snapshots of a task's plan and context, and the log of each restore ([Snapshots](#snapshots)) |
| `<git-path>/ari/hooks.json`, `mcp.json`, `skills.json`; `~/.ari/receipts/` for the user scope | no | `ari` | Receipts of the files that `ari hooks`, `ari mcp` and `ari skills` installed into, so uninstall can give back the original bytes |
| `<tmpdir>/ari-base-*`, `<tmpdir>/ari-index-<tag>-*` | no | `ari` | Temporary base worktrees for regression gates and temporary indexes, outside the repository; removed on success, failure and SIGINT, SIGTERM or SIGHUP. `<tag>` is the first 12 hex digits of the SHA-256 of the repository's real path, so that `ari doctor` can tell whose directory a killed run left behind (a base worktree says so through its `.git` link); doctor reports leftovers older than an hour and never deletes them |

`<git-path>` is `git rev-parse --git-path .`, so per-worktree state never collides between parallel agents. Records are written atomically (temporary file and rename) with sorted keys and two-space indentation. Every change to an existing record re-reads it under its lock, so a note written while `ari done` runs its gates is kept; when another command changed the status, stage, approvals, contract or frozen hashes meanwhile, `ari done` refuses to record the now outdated result. New contracts and knowledge entries are written to a temporary file and linked into place, so they appear complete or not at all and never replace an existing file. `ari new` writes the record before the contract, so an interrupted create leaves at most an untouched draft record without a contract, which the next create reuses. A record that went any further, or that cannot be read, keeps its id even when its contract is missing: `ari new` then takes the next free id and never replaces it.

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
| `pack` | Defaults to `config.pack`; must name a built-in or project pack, and the contract must declare a check for every check selection of the pack's stages |
| `scope` | Required, non-empty list of globs; the files the task may change. A glob matches files, so one with a trailing slash or an empty segment (`src/`, `src//a.ts`) is refused: use `src/**` |
| `lock` | Globs that must stay byte-identical from `start` onwards; each must match at least one file that git tracks or would track (escape `[ ] { } * ?` with a backslash) |
| `depends` | Task ids that must be `done` before `start` |
| `criteria` | Required for every pack except `spike`; each has a unique `id`, `text`, and at least one existing check name |
| `checks` | Map of name to `{ run, expect, timeout }`; `expect` is `pass` (default), `fail` or `regression`; `timeout` in seconds defaults to `config.checkTimeoutSeconds`, and a value beyond the timer limit (about 24.8 days) means no practical limit |
| `invariants` | Commands that must exit 0 at every implementation gate |
| `budget.attempts` | Failed `ari done` calls allowed before the task blocks; defaults to 3 |

The front matter and project packs may not define a key twice in one mapping, in block or flow style and whatever quotes or escapes spell it: YAML keeps the last value, which hides the first one from a reviewer. Keys with a tag or an anchor, aliases and collections as keys, and the explicit `? key` form are refused for the same reason. Text that only looks like keys, such as a block scalar or a multi-line string, is left alone.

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
| `ari start <id>` | ready | active | Requires dependencies done and free of cycles, no active task in this worktree, the task not held by another worktree, no uncommitted changes outside `.ari/` (tracked changes, staged or not, also when skip-worktree or assume-unchanged hides them from git, and untracked files not ignored), and every `lock` glob matching a file. Records the base commit, the contract hash, the gates hash, the hashes of locked files and stage 0. Sets the worktree's active task |
| `ari start <id>` | active or blocked | unchanged | Adopts a task that no worktree holds (a fresh clone, a removed worktree, a deleted pointer): sets this worktree's active task and changes nothing in the record |
| `ari done` | active | active (next stage) or done | Evaluates the current stage's gates (below) |
| `ari amend <id> --reason <text> [--onto <ref>]` | any but done | unchanged | Re-freezes the contract hash, the gates hash, the lock hashes and, for an active or blocked task, the current stage's test hashes; withdraws the current stage's approvals. Once stages have passed, the contract may only move to a pack that starts with the same stages. `--onto` (active or blocked only) moves the base to the merge base of `HEAD` and `<ref>`, after a rebase onto or a merge of upstream work. Records the reason, the hashes and any base move in history |
| `ari block <id> --reason <text>` | active | blocked | Records the question for a human |
| `ari resolve <id> --answer <text>` | blocked | active | Records the answer as a task note and as a `decision` knowledge entry, and resets attempts |
| `ari approve <id>` | active | unchanged | Records a human approval for the current stage, the working tree it was given for (without `.ari/tasks/**` and `.ari/knowledge/**`) and the hashes of the stage's artifacts, which git may ignore; refuses a contract or gates that differ from the frozen ones; hook adapters refuse this command from agents |

`ari done` first checks that the contract hash and the gates hash still match the frozen ones; a change needs `ari amend`. The gates hash covers the stages and gates of the pack and the configuration that decides them: `testGlobs`, `regression` and `review` (with `review.argus`), and the configuration of the agent that `review.agent` names. A configuration without a review agent hashes as it did before review agents existed. A record from before this hash existed needs one `ari amend`, and verification fails a done task without it. The contract hash is the SHA-256 of the text with any byte order mark removed and line endings normalised to LF, as the parser reads it. On success it stores the stage evidence and advances; after the last stage the task is `done`, the active pointer is cleared and the task's journal is consolidated: its statistics (events by type, and `failedAttempts`, the failed attempts in the record's history) go into `journalStats` and the journal is deleted. On failure it stores the failed attempt, increments `attempts`, prints every failing gate with the tail of its output and exits 1; when `attempts` reaches the budget the task becomes `blocked` with the reason "attempt budget exhausted".

`ari check` evaluates the same gates without recording an attempt or advancing, and says when the contract or the gates differ from the frozen ones.

`ari next` prints exactly one next action, computed only from the records, contracts, packs and the active pointers of every worktree:

1. An active task in this worktree: its current stage instruction and the commands to run (`ari check`, `ari done`).
2. A blocked task in this worktree: show its question and `ari resolve`.
3. Otherwise the first active or blocked task that no worktree holds and whose pack still has its stage: `ari start <id>` to adopt it.
4. Otherwise the first `ready` task whose contract can start, whose dependencies are done and that no other worktree holds, ordered by dependency depth then id: `ari start <id>`.
5. Otherwise the first problem by task id, as a `fix` action: a contract or record that cannot be read; an active or blocked task that no worktree holds and whose pack no longer has its stage; or a `ready` task whose dependencies form a cycle or name an unknown task, or whose contract can no longer start, for example because a `lock` glob matches no file any more.
6. Otherwise the first `draft` task: `ari ready <id>` after completing its contract.
7. Otherwise: `ari new "<title>"`.

Steps 1 and 2 read only this worktree's task, so a broken contract elsewhere never hides them, and `ari list` reports unreadable tasks beside the valid ones instead of failing.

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

Each stage evidence entry also stores the tree hash of the working tree, computed before the gates run with a temporary index (`git add --all` then `git write-tree`) and excluding `.ari/tasks/*.json`. Ariadne compares contents instead of trusting what makes git skip a file: the index's cached file times, a file system monitor, the untracked cache and replacement refs (`git replace`) have no say in the tree hash or the changed files. Clean filters from the local git configuration do, because Git LFS and git-crypt depend on them, so a person who reviews a machine's results should review its filters too. A working tree that git cannot index, such as one holding an embedded repository without a commit, fails `ari done` before any check runs and records no attempt. The stop hook compares it with the current tree to know whether gates have passed since the last change.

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

`ari new` writes `.ari/designs/<id>.md` from the design template when the chosen pack has an `artifact` gate with `sections`: the seven standard sections, each with a comment that says what belongs in it and the placeholder as its body (Context also tells the agent to list the knowledge entries it consulted by id), and any further section that the pack requires. It never overwrites a file that exists, and the JSON result and the text output name the file.

The design is checked while its stage runs. Once the stage has passed, `ari verify` does not read it again, so the design stage's evidence says that the design had the right shape and the right ids when it passed, not that it still does.

Approval binds the design as it does every artifact: `ari approve` records the hash of the design file, so any later edit of it, or of any file outside `.ari/tasks/` and `.ari/knowledge/`, withdraws the approval and the gate asks for a new one. The contract is frozen at `ari start`; changing it afterwards, also after the design stage passed, makes `ari done` and `ari approve` refuse until `ari amend`, which withdraws the current stage's approvals.

What the check cannot prove: it reads structure, not meaning. A section with one sentence of nonsense passes, the text of a criterion in the design is not compared with the contract's (only the ids are), the knowledge entries that Context names are not looked up, and nothing says that the design is true of the code or that the code follows it. It makes the empty or forgotten design impossible and gives the approving person a document in a fixed shape, with the same criteria as the checks that will judge the implementation; the judgement stays with that person.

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

`ari sleep` consolidates memory. It runs automatically when a task reaches `done` and from the pre-compaction hook, on demand, and, when `config.knowledge.sleepOnStop` is set, when an agent stops. Every pass is logged in a ledger and can be undone.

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
  "archive": ["kid-c"],
  "reason": "Two tasks read the same install fact twice"
}
```

Every referenced id must exist and be active, every entry must respect the size limit and use a valid kind and valid globs, and `constraint` or `decision` entries can be archived or replaced only with `--force`. Nothing is written unless the whole proposal is valid and passes the rehearsal. Merged entries record `supersedes`, replaced entries are archived, and promoted notes are marked. The optional `reason` names what motivated the proposal, such as the task that tripped over stale knowledge; it is kept in the ledger and never in a knowledge file.

#### Rehearsal

Before `--apply` writes anything, ari simulates the proposal against the last `config.knowledge.rehearsalTasks` (10) done tasks. Every entry that such a task used (the ids in its record's `knowledgeUsed`) and that was active, or had an active successor through `supersededBy` or `supersedes`, must still be so afterwards. Merging an entry into a new one keeps it; archiving it does not. Otherwise the apply is refused with the entry and the tasks that used it, and nothing is written, unless `--force` is given, which also lifts the protection of `constraint` and `decision` entries. An entry that was already lost before the proposal is not held against it. `0` switches the rehearsal off, and with fewer done tasks than the window all of them count.

It is the deterministic counterpart of keeping a consolidated entry only when it does not lose what worked: it proves that no entry in recent use disappears, not that a merged text is any good, which stays the proposing agent's job. The deterministic pass has no rehearsal of its own: a duplicate keeps its active original, decay retires only entries that none of the last `config.knowledge.decayAfterTasks` tasks used, and only the byte budget, a hard cap by design, can retire an entry that recent tasks used.

#### Dry run

`ari sleep --dry-run`, `ari sleep --apply <file> --dry-run` and `ari sleep --undo [<id>] --dry-run` run every check, including the validation and the rehearsal, and print what would change: the entries created (with the ids they would get), replaced by a merge or archived, each with a diff of its file, the journals that would be pruned and the notes that would be promoted. They write nothing: no knowledge file, record, journal or ledger entry. The preview of a pass folds the journals into the records in memory first, so it archives exactly what the real pass would.

#### Ledger

Every deterministic pass, every `--apply` and every undo writes one JSON entry to `<git-path>/ari/sleep/<timestamp>.json`, such as `20261202T101530123Z.json`; a second entry in the same millisecond gets `-2`. It is written atomically, under a lock that makes the sleep operations of a worktree take turns. It holds:

- what was pruned: the task and the number of journal events;
- what was archived: the reason (`duplicate`, `decay`, `budget`, `merge` or `proposal`), the successor, the original file's content with its SHA-256 and the SHA-256 of the file afterwards;
- what was created: the origin (a `merge` of which entries, or a `promotion` of which notes of which task) and the SHA-256 of its file;
- the notes promoted, the SHA-256 of the proposal file, the proposal's `reason` and whether `--force` was used.

Entries are never rewritten; an undo is an entry of its own. A pass that changed nothing is recorded too. The ledger lives in the worktree's git directory and is not tracked, like the journal.

#### Undo

`ari sleep --undo [<id>]` undoes one ledger entry: the given one, or the latest that changed knowledge and was not undone yet. It writes the archived files back byte for byte from the ledger, deletes the files the entry created and marks the notes it promoted as unpromoted again. It does so only for files still as the entry left them (same SHA-256). If any file was edited, deleted or archived again since, nothing at all is changed, and the error names the file with a hint; this is the same promise as `ari mcp uninstall`. A file that was already given back by hand counts as done. `ari knowledge restore <id>` gives back a single archived entry in the same way, from the ledger when it still holds the entry's original bytes, and otherwise by marking the entry active; it also works for entries archived with `ari knowledge archive`.

Journals that a pass deleted cannot come back: undoing a pass lists them and leaves them deleted, and pruning stays out of undo.

#### Due

`sleepDue` (`services/sleep-due.ts`) is a pure function from facts to an answer. Sleep is due when a done task still has a journal, the active knowledge exceeds `config.knowledge.maxBytes`, or there is a candidate backlog (merge clusters, unpromoted notes of done tasks, overlapping decisions). `ari sleep --if-due` runs the pass only then, and otherwise says that nothing is due and exits 0.

#### At the end of a turn

`config.knowledge.sleepOnStop` (default `false`) makes the `stop` event run the pass. It runs only after the stop was allowed, never while ari still blocks the agent, and only when the pass has work of its own: a done task has a journal, or the active knowledge exceeds the budget. A candidate backlog needs an agent's judgement, so it does not trigger a pass, and the check skips the search for candidates, so an ordinary stop stays cheap. If the pass fails, the hook writes a warning and allows, like the other events that do not decide permissions.

#### What is borrowed

| Idea | Here |
|---|---|
| Consolidation after an awake phase (the sleep framework) | The journal is written while tasks run; `ari sleep` folds it into the records (`journalStats`, `knowledgeUsed`) and then merges and archives knowledge |
| Pruning after consolidation (the sleep framework) | A journal is deleted only after it has been folded into its record; entries are archived, never deleted |
| Rehearsal before trusting a consolidated entry | The rehearsal replays the usage records of recent done tasks against the proposal and refuses a change that loses an entry they used |
| Small, localised edits that name the failure behind them (weight-space programming) | Each edit touches one entry file and carries its reason: a duplicate of an older entry, unused by the last N tasks, over budget, or the proposal's `reason` |
| A change is kept only if it does not make things worse | The rehearsal, with `--force` as the deliberate override |
| Everything is logged and can be reverted | The ledger, `ari sleep --undo` and `ari knowledge restore` |

What is not borrowed: weight updates (nothing is trained, since memory is plain files that are read into a context), and synthetic dreaming (the rehearsal replays what real tasks used and generates nothing).

Sources: [The SLEEP framework](https://research.google/blog/the-sleep-framework-a-new-way-for-llms-to-retain-knowledge-in-continual-learning/) (Google Research; the paper is arXiv 2606.03979, cited at the top of this document) and [Weight-space programming](https://rikiyat.github.io/blog/weight-space-programming/). The second source says nothing about agent memory; the mapping of its small, explained and logged edits onto knowledge entries is this project's own.

### Snapshots

`ari snapshot` saves the plan and the context pack of a task, so that an agent whose context was reset or compacted can read back what it knew, and a person can see how the plan evolved. It keeps the discipline of the sleep ledger: entries under the git path, written atomically under a lock, never rewritten, validated when read, restored byte for byte, `--dry-run` for the restore, and everything that changes files is logged. The id, the file name and the rule for two entries in the same millisecond (`-2`) are the sleep ledger's, from the same code.

#### What is captured

One entry, `<git-path>/ari/snapshots/<timestamp>.json`, holds:

- the id, the time, the task, the optional `--reason` and the trigger: `manual`, `pre-compact`, `approve` or `stage`;
- the contract's text and its SHA-256, and the record's pack, stage (index and name) and status;
- the bytes, with their SHA-256, of every file that an `artifact` gate names in any stage of the task's pack, when the file exists: for `sdlc` and `spike` that is `.ari/designs/<id>.md`. A file that is a symbolic link, lies behind one, is not a regular file or is larger than 1 MiB is left out, and the command says so;
- the task's notes;
- the context pack as `ari context` renders it at `config.context.budget`: its Markdown, SHA-256, the ids of the knowledge entries in it and its token estimate.

An entry never holds environment values, credentials or command output. The context pack is the one place where output could get in, so a snapshot renders it without the output tail of failed checks (the failure keeps each gate's summary and details), and building it does not append the `context` journal event that `ari context` appends, so a snapshot never counts as a task's use of a knowledge entry. The commands in the journal tail appear as `ari context` shows them. A snapshot is a local file in the git directory, like the journal, and is not tracked.

When the latest `save` entry of the task has the same contract hash, stage, status, design hashes, notes and context pack hash, nothing is written and the command says which entry is still current. Only the latest entry counts, so going back to an earlier version of a design saves again. The context pack includes the journal tail, so an edit or a tool call that an agent hook journaled counts as a change.

#### When it is taken

By hand, `ari snapshot [--task <id>] [--reason <text>]` (the active task by default). Automatically, when `config.snapshots.auto` is on (the default):

| Trigger | When |
|---|---|
| `pre-compact` | The `pre-compact` hook event, first, before the compaction is journaled and before the sleep pass, so the pack is what the agent knew. It runs inside the hook's existing time limit and saves the task that this worktree holds (active or blocked); with none, there is nothing to save |
| `approve` | After `ari approve` recorded an approval, so the design is kept as it was approved |
| `stage` | When `ari done` advances to the next stage, not when it finishes the task: a done task's plan is final, and a restore refuses it |

An automatic snapshot is best effort and never decides anything. When it fails (the directory cannot be written, an entry or the pack cannot be read), the hook writes a warning to stderr and allows, like the other events that do not decide permissions, and `ari approve` and `ari done` write the warning to stderr and finish as they would have: the exit code and the result are unchanged. A snapshot that was written adds an optional `snapshot` field with its id to the result of `ari approve` and `ari done` (and a line to their text); without one, those results are as they were. `ari snapshot` itself fails like any command.

`config.snapshots.keep` (default 25) bounds the entries per task, counting saves and restores. After a write, the oldest entries beyond the limit are deleted, and the ids of the deleted entries are recorded in the `pruned` list of the entry that caused it. An entry that a restore just used is never the one it prunes. Neither setting is part of the gates hash.

#### Restore

`ari snapshot restore <id> [--dry-run]` writes the design files of a `save` entry back, byte for byte, and prints the context pack that the entry saved. Only a file whose current bytes differ is written, a missing one is created, and no file is deleted. It refuses, changing nothing, when:

- the entry's text does not match a stated SHA-256 (a hand-edited entry);
- the task is `done`;
- the contract's hash is not the entry's (the message says `ari amend`: restoring a design over a contract it was not written for would leave them out of step);
- the entry names a file that is not exactly an artifact path of the task's pack. An entry whose path would leave the repository, or is absolute, cannot even be read: it is reported as unreadable;
- a file to write, or a directory above it, is a symbolic link, or the file is not a regular file.

Restore writes only under `.ari/designs/`. A pack may name an artifact elsewhere; the snapshot holds it, and the restore lists it as not restored and leaves it alone. It never touches a task record, a contract, knowledge, the journal or the rest of the working tree; the only bytes it can replace are those of the design files, and it keeps them (see below). An approval covers the exact bytes it was given for, so restoring different bytes makes an approval of the stage invalid: the command says so, and a human runs `ari approve` again after reviewing the restored file.

A restore that wrote files is itself an entry (`kind: "restore"`), with the id of the snapshot it restored and, for each file, the bytes it replaced (`null` for a file that did not exist) and the hash it wrote. That is how an overwritten design can be found again, with `ari snapshot show <id> --json`. There is no command that undoes a restore; the log is there to be read.

`ari snapshot list [--task <id>]` prints the entries oldest first and the entries it cannot read, and `ari snapshot show <id>` prints the plan summary and the saved context pack, with the integrity problems of an entry whose text does not match its hashes. `--json` gives everything. Every entry is validated with the same strictness as the sleep ledger, and `ari doctor` warns about an entry that cannot be read or is not intact, and about a directory that cannot be written.

#### How it differs from sleep

| | Sleep | Snapshots |
|---|---|---|
| Subject | Project knowledge, and journals | One task's plan and context pack |
| Written | By a pass, an `--apply` or an undo | By hand, before a compaction, after an approval and at a stage change |
| What it changes | Knowledge files, records (notes, journal statistics) and journals | Nothing, apart from design files when a person restores one |
| Undo | `ari sleep --undo`, for files still as the entry left them | None; a restore keeps the bytes it replaced |
| Scope | Shared by every worktree through tracked files | The worktree's git directory, untracked |

`ari uninstall` leaves the snapshots alone, with the rest of the state under the git directory, and so does `ari sleep`.

### Replay

`ari replay [--since <ref>]` re-runs the checks of every `done` task whose scope matches a file changed since the reference (default `HEAD~1`). Each check must do what the task's final evidence expected of it; a check that the final gates did not run must meet its declared expectation, and a regression check must pass. It reports each task that no longer passes, with the knowledge entries that cite it as a source, and exits 1 when any task regressed.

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
- `ari uninstall` is the mirror. The per-layer uninstallers decide from a file's text and its receipt, and write through a file view that is the disk or an in-memory overlay, so `--dry-run` previews the same decision, also for two layers that share a file (Gemini CLI's hooks and MCP server). It removes the layers in the reverse order of install, so each receipt still matches the file that it was made for and the original bytes come back. It never touches `.ari/`, the `AGENTS.md` block, routing, the state under the git directory or the trust record, and lists them with the way to remove each.

After a run, `ari install` prints, and puts in `--json`, how to undo each row (`undo`) and how to get back to work (`resume`, built from the tasks and the sleep ledger that are really there).

| Layer | Works with | Provided by |
|---|---|---|
| Instructions | every agent that reads `AGENTS.md` | `ari init` writes a managed block between `<!-- ari:begin -->` and `<!-- ari:end -->` |
| Self-description | every agent with a shell | `ari --help --json` |
| Git hooks | every agent and person | `ari hooks install --agent git`: `pre-commit` runs `ari scope --staged`, `pre-push` runs `ari verify` |
| CI | everything merged | `ari verify --base <ref>` as a required check |
| Agent hooks | agents with lifecycle hooks | `ari hooks install --agent <name>`; the agent calls `ari hook <name> <event>` |
| MCP tools | agents that speak the Model Context Protocol | `ari mcp install --agent <name>` registers `ari mcp serve`, whose tools return the `--json` documents |
| Skills | agents that load skills on demand | `ari skills install --agent <name>` writes six skills, and a seventh for Claude Code only, one `SKILL.md` each, that load by their descriptions ([Skills](#skills)) |
| Headless runs | agents with a non-interactive mode | `ari agents add <preset>`, then `ari run`, with `routing` choosing the agent per stage |
| Review agents | agents with a read-only mode | `ari review`, and `review.agent` for the `review` gate |

Hook adapters translate each agent's payload into six normalised events and translate the decision back:

| Event | Decision |
|---|---|
| `before-edit` | Deny a path outside the active task's scope, inside `lock`, under `.ari/` (except contracts and designs, which include spike findings), or in the parts of `.git` that hold hooks, configuration, refs and ari's state |
| `before-shell` | Deny `ari approve`, `ari trust`, `ari setup`, `ari uninstall`, `ari hooks uninstall` and a commit that skips git hooks; deny a plain write that `before-edit` would deny; ask when a command that ari does not resolve mentions `.ari/` or a locked file; allow everything else ([Security](#security)) |
| `after-tool` | Append a journal event; never blocks |
| `stop` | Block while the active task's current stage has no passing evidence for the current tree, telling the agent to run `ari done`; never block twice in a row for the same tree. With `config.knowledge.sleepOnStop`, run the sleep pass when the stop is allowed and the pass has work ([Sleep](#sleep)) |
| `pre-compact` | Save a snapshot of the active task ([Snapshots](#snapshots)), then run the deterministic sleep pass; a failure of the snapshot only warns |
| `session-start` | Print the context pack; with no active task, print the session brief ([below](#the-session-brief)) |

Without an active task, `before-edit` and `before-shell` only protect ari's own state, and the other events allow; `session-start` then prints the brief. When ari cannot decide (an unreadable project or payload, an error, or 20 seconds without an answer), `before-edit` and `before-shell` fail closed: they deny or ask. The other events allow and write a warning to stderr.

`ari hooks uninstall` restores the settings file that `ari hooks install` found, when nothing has changed it since. Otherwise it removes only ari's handlers. `ari mcp uninstall` and `ari skills uninstall` keep the same promise for the server entries and skills they wrote, and none of the installers replaces an entry or a file that ari did not write. An agent cannot take its own guardrails away: the shell hook denies `ari uninstall` and `ari hooks uninstall`, and none of the MCP tools or agent hook paths calls an installer.

Adapters only exist for agents whose hook protocol is documented; others use the instruction, git and CI layers.

`ari run [--agent <name>] [--model <model>] [--task <id>]` drives a task headlessly: it starts the task when needed, sends the agent the context pack and the current instruction, waits for it to exit, runs `ari done` (unless the agent ran it during the turn, whose result then counts), and repeats with the failure report until the task is done, blocked or out of attempts. Without `--agent`, `config.routing` chooses the agent and model for each stage, so one agent can write the failing tests of a `tdd` task and another make them pass; ari checks every agent the run may use before it starts the task. The agent runs in its own process group without a terminal; an interrupted `ari run` sends that group SIGTERM, then SIGKILL after five seconds, and records nothing, and `timeoutSeconds` ends a turn the same way. The agent command comes from `config.agents.<name>.command`, an argument array in which `{prompt}` and `{model}` are replaced; `modelFlag` passes a model to a command without `{model}`, and the agent's environment is a small base set plus the variables that `env` names (`inheritEnv: true` passes everything). Ariadne never adds permission-bypass flags, and `ari agents add` writes each preset's least-privilege, non-interactive flags.

### The session brief

A session often starts where no task is active: a fresh clone, a finished task, a new worktree. Printing nothing there leaves the agent to guess which work exists and which rules hold, so `session-start` prints a short brief: the tasks that can be worked on, the latest snapshot of an active task and the project's `constraint` and `decision` entries that have no scope (the ones that bind every task). Everything is read from the task records, the knowledge store and the snapshot ledger; nothing is generated, so the brief is the same for the same files.

It is bounded on purpose. `context.briefBytes` (default 2000) caps it, whole lines are kept in a fixed priority (tasks, then the snapshot line, then the rules by id) and what does not fit is counted in a closing line instead of being cut in the middle. The brief is advice for the first minute: `ari next`, `ari context` and `ari snapshot show` give the detail, and the gates decide as always. It does a bounded amount of work, too: it reads the task records and knowledge entries once and at most the newest 40 snapshot entries, so it ends far inside the 20 seconds that a hook has. It adds no way to write anything, and it fails open like the other events that do not decide: an unreadable part is left out with a warning on stderr. `hooks.brief` turns it off, and the hook then prints nothing, as it did before the brief existed.

### Skills

A skill is text that an agent loads on demand: a `SKILL.md` whose description says when to load it. `ari skills install` writes six for each agent and a seventh for Claude Code, each in its own directory (`<skills directory>/<name>/SKILL.md`), so an agent reads only what the work in front of it needs. A skill guides and cannot guarantee: an agent may ignore it. The guarantees sit elsewhere: in the gates that `ari done` evaluates (the shape of the design and its trace to the contract's criteria, the approval bound to the design's bytes, the checks, the scope, the review), in the ledgers that make state visible and reversible (snapshots and sleep, under the git directory) and in the MCP tools, which return the same documents as the commands. A skill carries no code and runs nothing itself. The exception in effect is `ariadne-setup`, whose steps have the agent run the repository's own install and test commands in a throwaway clone, with the rights of the person who started it.

| Skill | Loads when | Works on |
|---|---|---|
| `ariadne` | the repository has `.ari/` | the loop, every gate, what only people do |
| `ariadne-design` | a feature needs a design, or a task is in the design stage of `feature` or `sdlc` | `.ari/designs/<id>.md` and the `artifact` gate with `sections` and `traceable`; the knowledge store (search before, record the decision after); snapshots |
| `ariadne-contract` | a request has to become a contract | `.ari/tasks/<id>.md`, the choice among the built-in packs, `ari ready` and `ari start` |
| `ariadne-implement` | a task is in an implement stage | the stages of `basic`, `tdd`, `bugfix` and `refactor` and the implement stage of `feature` and `sdlc`; the attempt budget; `ari block` |
| `ariadne-review` | a task is in review, or findings arrive | `ari review`, the `review` gate, the severities, Argus candidates and the answers a reviewer may give |
| `ariadne-memory` | something is worth keeping, or the context was lost | task notes, the knowledge store and its kinds, `ari context`, the snapshot and sleep ledgers |
| `ariadne-setup` | a person types `/ariadne-setup` (Claude Code only; a model never starts it) | `testGlobs`, `regression.setup` and `checkTimeoutSeconds` of `.ari/config.json`, the rehearsal in a clone, notes that a person confirms and at most two project skills (`project-contract` and `project-verify`, under `.claude/skills`, with nothing that runs on load) |

The gates dictate the order of the work. The contract comes before the design, because a task must be active before `ari check` or `ari approve` accepts it and the design must list exactly the contract's criteria; a criterion that changes later needs `ari amend`, which a person runs. Every skill ends with what only people do, and none tells an agent to run `ari approve`, `ari amend`, `ari resolve` or `ari trust`, or `ari snapshot restore` over an approved design. The managed `AGENTS.md` block says the same in three lines for agents that do not load skills: the design comes first and a person approves it, save `ari snapshot` before asking, and where the skills live.

A skill that drifted from the CLI would teach a command that fails, so the test suite parses every skill and the `AGENTS.md` block. Every `ari` command and subcommand must exist in `ari --help --json`, every option must belong to its command, every `ari_*` tool must be in the list that the MCP server serves, every pack must be built in, every gate kind must exist and every note kind must be real. A second test runs the sequence that the skills prescribe through the public CLI in a temporary repository, with a scripted person for the approvals.

The installer treats each skill as it treated the single skill before. Every file has its own receipt, a second run changes no byte, an edited copy is brought back to the current text, and `ari skills uninstall` gives back the original bytes. A `SKILL.md` that ari did not write is refused for that skill only: the others are written, the refusal is named and the command exits 1. `ari doctor` and `ari install --check` read one target for each agent and scope that covers every skill that the agent gets (seven for Claude Code, six for the others), and name each skill that is missing or outdated with the command that fixes it. An installation from before there were six, which has only `ariadne`, shows as outdated, and the next `ari install` or `ari skills install` adds the rest and refreshes `ariadne`. An installation for Claude Code from before `ariadne-setup` reports it as missing in the same way (`ari doctor` warns and exits 0, `ari install --check` exits 1) until one of those commands runs again; the other agents are unaffected.

`ariadne-setup` is the one person-only skill. Its front matter carries `disable-model-invocation: true` after the description, which keeps it out of the model's own list in Claude Code and leaves `/ariadne-setup` to people. That key is honoured by Claude Code; ari has not verified it for the other agents, and a skill that three agents may start themselves would be mislabelled, so `skillsFor(agent)` gives the skill to Claude Code only. Cursor also reads `.claude/skills`, so it can see the Claude copy, and `ari install` says that Cursor then loads the other six twice. The text never names a command that starts it and never moves a people-only command into the agent's reach.

`ari setup` starts that skill, and it is the only way ari starts a person's own interactive Claude Code. It runs a fixed argv, `claude --permission-mode default --strict-mcp-config --settings <JSON> -- /ariadne-setup`, that never comes from `.ari/config.json`; the settings JSON overrides `ARI_TRUST_CONFIG` with an empty value, because a project's `.claude/settings.json` can set `env`, denies reads of env and key files and edits of `.ari/` and the settings files, denies the people-only commands (under both bin names, and with `--json` or `-j` before the command name), and asks before an edit of `.agents/skills`. The rules are best effort and the launcher cannot stop what Claude Code runs once the folder is trusted, so it is for repositories that the person already trusts. Everything it executes is found through absolute `PATH` entries, and the session gets only those, because a repository can fill a relative one. It checks that the copy of the skill that Claude Code would run, in Claude Code's own lookup order, is byte for byte the bundled one, since a personal copy shadows a project copy and a project skill's front matter can pre-approve tools; a missing skill otherwise gives exit 0 and an empty session. When the session ends it lists what changed, from a before-and-after hash (content and mode) of the files that matter: the settings, `.mcp.json`, the skills, commands, agents and rules of Claude Code, the instruction files, `.ari/`, and, from the common git directory that the regression worktree shares, the hooks (also the directory that `core.hooksPath` names), `config` and `info`. Each place has its own budget and is listed before the next, so a flood under `.ari/` cannot hide a hook; a link is followed only when its target is inside the repository; and whatever it did not compare (a budget, an unreadable path, a link that leaves the repository, a failed question to git) is named, and then the report never says that nothing changed. No model is involved and every path is escaped. `docs/reference.md` lists the refusals in their order.

### Review agents

A review agent judges a change without being able to change it. `ari review` and the `review` gate with `config.review.agent`:

1. hash the working tree, as the evidence does, and commit that tree on top of the task's base with a fixed identity, without moving a ref or touching the index;
2. check the commit out in a temporary detached worktree outside the repository, as the regression gate does, and remove it on success, failure and interrupts; there, give what would configure an agent the suffix `.ari-withheld`, leave `.env` and `.env.*` files out, put the base version of the instruction files, the package manager and runtime settings files and the imported files that the change touches back under their names, and hash this prepared copy;
3. run the agent's `reviewCommand` (or `command`) there, while the directory is a git repository of its own, in its own process group, with the contract, the changed files and their diff since the base in the prompt, and `timeoutSeconds` or `checkTimeoutSeconds` as the limit;
4. accept exactly one JSON object, bare or as the only fenced block, of the form `{ "verdict": "pass" | "fail", "findings": [{ "severity", "file", "line", "summary" }] }`, validated strictly;
5. give the copy its worktree link back, then hash it and the real working tree again, and compare the copy with the prepared one. Both hashes of the copy run without inherited git location variables and with the copy as their work tree, so they describe the copy wherever ari was started from.

An agent CLI loads settings, hooks, MCP servers and instructions from its working directory, and a reviewer's configuration must not come from what it reviews. ari therefore prepares the directory instead of relying on flags, so the same holds for every review command, including one that a configuration stored before. The files are renamed rather than deleted: the reviewer can still read them, other files can still be understood, and the diff needs no special case. `.env` files, and every file whose name starts with `.env.`, are the exception and are left out, because they hold secrets rather than anything to review, and a new name would take them out of reach of a rule that denies `.env` by name. The same rule that keeps the base version of a touched instruction file applies to the files that choose what a package manager, a runtime or a version manager starts from the working directory (`.npmrc`, `.yarnrc`, `.yarnrc.yml`, `bunfig.toml`, `.tool-versions`, `mise.toml` and `.mise.toml`), because a launcher that starts a reviewer reads them there. Preparing the copy must neither run a filter program nor write what a filter decrypted into the object database of the repository, so every git command that checks the copy out, prepares it or hashes it runs with each configured filter driver switched off, whichever attributes file selects the driver: the names come from `git config`, and a name that cannot be passed on a command line (it has an `=` or a line break) stops the review with `ReviewCopyFilterName`. Every file in the copy therefore holds what git stores for it. A renamed file is also checked out again from what git stores for it, and the `.gitattributes` files above a file that goes back into a renamed directory stay in place, so that no conversion that matches only the new name can change what git stores. The git commands that prepare and hash the copy name it as their work tree: with `extensions.worktreeConfig`, a `core.worktree` of the repository also applies to a linked worktree and would point them at your own files. The hashes of your working tree before and after the review run without git hooks too, because they write an index. Every git command of ari (the cleanup of the worktree included), the argus commands and the agent also look programs up only through the absolute entries of `PATH`, so a relative entry such as `bin` names nothing during a review, in the copy or in your repository. The temporary directory must lie outside the repository, because a CLI also reads configuration and instructions from the parent directories of its working directory; otherwise the review stops with `ReviewCopyInsideRepository`. User-level MCP servers and hooks run with the copy as their working directory, which is why the `claude` review preset starts no MCP server from your user settings. Instructions can import other files, so the rule for touched instruction files follows `@path` imports, except an import whose last path part is `.gitattributes`: that file stays as the change has it, because git applies the attributes of the copy from it and a second version would change what git stores. In a linked worktree a CLI can take project settings and project trust from the main checkout, so for the run the directory is a repository that only borrows the objects and repeats the names of the branches, tags and remote-tracking branches, which configure nothing. The link comes back before the copy is hashed, so that the repository's own git configuration (filters, line endings) applies to both hashes and nothing that the agent wrote to its git configuration does. [The command reference](reference.md#what-the-review-copy-holds) lists the names.

The review fails closed. A non-zero exit, a timeout, more than 1 MiB of output, an answer of any other shape, a `pass` with a critical or major finding, a changed file in the copy and a changed working tree all fail it, and `problems` says why. The gate keeps the findings as its details and the agent's run as a check named `review:<agent>` in the evidence; `ari review` records nothing. Each preset's review command is read-only on its own (`--tools Read,Grep,Glob` with `--permission-mode dontAsk` and `--strict-mcp-config`, `--sandbox read-only`, `--approval-mode plan`); the copy and the tree hashes catch an agent configured without that.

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

`testGlobs` match files, so a glob with a trailing slash or an empty segment is refused, as in a contract's `scope`.

The `knowledge` section only tunes memory. It is not part of the gates hash, so changing it, `rehearsalTasks` and `sleepOnStop` included, never invalidates a started or finished task. `context.briefBytes` and `hooks.brief` tune the [session brief](#the-session-brief) and are outside the gates hash and the trust digest. `snapshots` is outside the gates hash too: `auto` (default `true`) turns the automatic snapshots on or off, and `keep` (default 25) is the number of entries kept per task ([Snapshots](#snapshots)).

`review` takes either `command` or `agent` (with an optional `model`), never both, and optionally `argus` (see [Argus candidates as review evidence](#argus-candidates-as-review-evidence)). Each entry of `agents` has a `command` and optionally `reviewCommand`, `model`, `modelFlag`, `env` (variable names, never values), `inheritEnv`, `timeoutSeconds` and `roles` (`task`, `review`; default `task`). `routing.default`, `routing.stages.<stage>` and `routing.review` take `"<agent>"`, `"<agent>:<model>"` or `{ "agent", "model" }`. Every agent that `routing` or `review.agent` names must exist and have the role it is used for; [the command reference](reference.md#agent-configuration) describes each key.

## Security

The `checks` and `invariants` of a task contract are shell commands from the repository, with the same trust as package scripts. Ariadne runs them with the repository root as the working directory and the caller's environment without git's location variables, captures their output, and never prints environment values. The commands that `.ari/config.json` and the project packs define (`agents`, `review.command`, `review.argus`, `regression.setup` and `command` gates) need more: a [trust record](#trust-in-the-commands-of-ari) on this machine. The [security policy](https://github.com/r5n-labs/clis/blob/develop/SECURITY.md) lists what each package runs and sends, and how to report a vulnerability.

Agent commands in `config.agents` are configuration commands too. Ariadne never adds permission-bypass flags to them. An agent gets only a small base set of variables (`HOME`, `PATH` and the locale, terminal and `XDG_*` ones) plus the variables its `env` names, so a token in your shell reaches an agent only when you name it; `inheritEnv: true` is the explicit choice to pass everything, and the gates hash of the review agent covers it. `ari agents list` shows the names alone. A review agent runs in a temporary copy, and its verdict counts only when neither the copy nor the working tree changed. The MCP server exposes no tool for `ari approve`, `ari amend`, `ari resolve`, `ari trust`, `ari install`, `ari uninstall`, `ari setup`, `ari snapshot restore`, `ari sleep --apply`, `ari knowledge restore` or `ari doctor`; the list of tool names and the list of these operations live in one module, and a test fails when a tool is added that names one of them.

### Trust in the commands of .ari

A repository that you only cloned decides what `.ari/config.json` and `.ari/packs/` contain. Without a further step, `ari run` or `ari done` there would run the commands they define. Ariadne asks for trust once per machine, as direnv does for an `.envrc`:

- **What is pinned.** The SHA-256 of the canonicalised executable part of the configuration: every `agents` entry with all its keys, `review.command`, `review.argus`, `regression.setup` and the `command` gates of the project packs, with the real path of the repository's root as the key. Routing, the default pack, `testGlobs`, timeouts and the remaining settings only choose among pinned commands, so they stay outside it; a model name that routing, `review.model` or `--model` supplies fills the pinned `{model}` or follows the pinned `modelFlag`. The record is the file `~/.ari/trust/<sha256 of the path>.json` (mode 0600; `HOME` moves it), and a record that cannot be read or names another path counts as no trust.
- **Where it is enforced.** At the points where a configuration command starts: `runAgentProcess` for agents (`ari run`, `ari review` and the review gate with `review.agent`), `runTrustedProcess`, which they share and through which argus starts, and the one function through which `regression.setup`, `review.command` and the command gates of project packs run. Both call the same guard. `ari run` and `ari review` also ask before they start a task or make a snapshot, so a refusal changes nothing.
- **The decision.** `ARI_TRUST_CONFIG=1` (exactly `1`) in the environment; else a record that matches; else the prompt of a terminal, whose default is no and which lists every command first; else `Exit` with the tag `ConfigNotTrusted` and a hint that names `ari trust` and the variable. A refusal comes before the process starts, so it records no attempt and no journal entry.
- **What a person reads.** The prompt and the text of `ari trust` list the commands through one function, which says under each agent command how a model name is added to it, and writes control, format and line or paragraph separator characters as `\uXXXX` escapes, keeps newlines and tabs, and indents the further lines of a command under its entry. `--json` and the digest use the strings as the configuration holds them.
- **What it leaves alone.** Everything that starts no configuration command: reading commands, `ari verify` and `ari replay` (which only re-run contract checks), the git hooks, the agent hooks, the MCP read tools, and `ari check` and `ari done` for stages whose gates only run checks and invariants. A configuration that starts no command (`not-required`) never needs a record.
- **Carried through ari's own edits.** `ari init`, `ari install`, `ari agents add` and `ari agents remove` write the configuration themselves. When it was trusted, or started no command, before the edit, they record the result; when it brought commands that nobody trusted, they record nothing, so an edit of ari's cannot launder a hostile configuration.

Limits. Contract `checks` and `invariants` run with package-script trust and are not part of the record: a task contract is code that the repository ships, like a `package.json` script. The record does not stop an agent that you started from editing files; it makes ari refuse to run configuration commands that changed afterwards. `ARI_TRUST_CONFIG` is not passed to an agent with a minimal environment, so an `ari` that such an agent starts needs the record. The shell hook denies `ari trust` to agents, but it is early feedback and does not resolve shell code, so the record is the check that decides, not the hook.

### What the shell hook is for

The `before-shell` hook is early feedback for common mistakes. It reads a command as text and does not run or resolve shell code, so an agent can get past it. `ari done`, `ari verify`, the git hooks and CI decide: they compare the files themselves, however they were changed.

The hook applies these rules in order:

1. Deny a command in which `ari approve`, `ari trust`, `ari setup`, `ari uninstall`, `ari hooks uninstall`, `git commit --no-verify` (`-n`) or another `core.hooksPath` appears as words, also inside quoted strings, substitutions and here-documents, when the command runs in an ari project or a word of it is a path in one.
2. Deny a plain write to ari's state, a locked file or a file outside the scope, with the reason that `before-edit` gives. A plain write is a simple command made of literal words: a redirection, `rm`, `rmdir`, `mv`, `cp`, `ln`, `touch`, `tee`, `truncate`, `mkdir`, `dd of=`, `sed -i`, `perl -pi`, `git checkout -- <path>`, `git restore`, `git rm` or `git mv`. Paths resolve against the working directory, or against the directory after a leading `cd <dir> &&` chain. `/dev/stdout`, `/dev/stderr` and descriptors 1 and 2 are the command's own streams and are not checked. A file that git ignores may be written outside the scope, and `mkdir` may make any directory in which the scope can hold a file. Removing or restoring a directory that holds a protected file is denied, whether or not that file would change: name the paths instead.
3. Ask when the command mentions `.ari` or the path of a locked file, and also holds a word that can write and that rule 2 did not resolve: a command of the list above, `sh -c`, `python -c`, `node -e`, `perl -e`, `eval`, `xargs`, or `find` with `-exec` or `-delete`. The literal arguments of a command that reads, commits or sends text, such as `cat`, `grep`, `git commit` or `gh`, do not count, and neither does a message that it gets as `"$(cat <<'EOF' …)"`. Agents without an ask decision deny instead.
4. Allow everything else.

Outside these rules, the hook does not analyse:

- variables, globs, braces, `~`, arithmetic and the results of substitutions;
- code in strings and here-documents for a shell or an interpreter (apart from rule 1), scripts, functions, aliases, and what a package script or `make` runs;
- a relative path after any other change of directory, `cp -t`, and paths that a command reads from a file or from stdin;
- the file behind a descriptor path: a write to `/dev/stdin` or `/dev/fd/<n>` other than 1 and 2 is left to rule 3, and nothing checks a file that the command line redirected into descriptor 1 or 2;
- every program that rule 2 does not name, such as `patch`, `rsync`, `install`, `tar`, `curl -o`, `awk`, formatters and code generators;
- every other git command, such as `git apply`, `git stash`, `git reset`, `git clean` or `git checkout <branch>`;
- `ari` or `git` under another name.
