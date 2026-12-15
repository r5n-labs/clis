# Check paths under .ari and every commit against task scopes

## Problem
<!--
What is wrong or missing, for whom, and what happens today.
-->
There are two gaps in what ari checks against task scopes.

**1. Everything under `.ari/` is exempt from scope.** `outsideAri` (`services/store.ts`) drops every path under `.ari/` before the scope gate, `ari scope` and verify compare paths with a task's scope. I reproduced this with a task whose scope is `src/**`:
- it wrote `.ari/sneaky.test.ts` and `.ari/packs/weak.yaml`;
- `ari scope` exited 0 and checked only `src/done.txt`;
- `ari done` finished the task;
- `ari verify --base` reported `failed: []`.

A file under `.ari/` is still a file: a test runner, a bundler or a later task can pick it up. Exempting a whole directory such as `.ari/designs/` keeps the hole open one level down, because a runner that does not skip dot-directories collects `.ari/designs/x.test.ts` too.

**2. Commits that belong to no task are never checked, even with `requireTask: true`.** Verify only checks changes that fall in a task's window. The pre-commit hook enforces `requireTask`, but `git commit --no-verify` skips it. I reproduced this: a task finished, and then a docs change committed with `--no-verify` passes `ari verify --base <ref>`. The hook and verify also disagree the other way: under `requireTask` the hook refuses a commit that only records a note or edits the configuration, which verify would accept.

## Context
<!--
What already exists that this design has to respect.
List the committed knowledge entries you consulted by id, one per line: - <id>: why it matters (find them with ari memory --search <words>). Never cite a local: entry or copy its text; designs are committed.
-->
**Where the exemption is used.** `outsideAri` and `isAriPath` serve two purposes today:
- **Scope checks:**
  - `services/gates.ts` `scopeGate`;
  - `services/hooks/scope.ts` `checkScope` and `finishingCommit`;
  - the scope reproduction in `services/verify/reproduce.ts`, after the history task.
- **The start:** `requireCleanTree` in `services/workflow.ts` lets a task start with dirty paths under `.ari/` only, because records, contracts and designs are dirty then. Its message, `Task "<id>" cannot start with uncommitted changes outside .ari: <paths>`, is pinned by `tests/services/workflow.test.ts`.
- **Other purposes, which this task leaves alone:**
  - the regression test files in `services/regression.ts`;
  - `scopedTestHashes`;
  - `services/knowledge.ts`;
  - `services/replay.ts`;
  - `services/run-queue/worktree.ts`;
  - the agent write policy, where `services/hooks/write-policy.ts` lets agents write only `.ari/tasks/*.md` and `.ari/designs/**`.

**What ari writes under `.ari/`:**
- records and contracts in `.ari/tasks/`;
- designs in `.ari/designs/`: the built-in packs and this repository's `autonomous` pack declare `.ari/designs/{id}.md`;
- knowledge entries in `.ari/knowledge/<id>.md`;
- the configuration in `.ari/config.json`, written by `ari install` and `ari agents add`, with project packs in `.ari/packs/<name>.yaml`;
- `.ari/allowed_signers`, which the signing task adds.

Snapshots, ledgers and the journal live in the git directory.

**History of this repository.** The squash commit of task `order-and-group-tasks-with-priority-and-labels` changed `.ari/config.json` and `.ari/packs/autonomous.yaml` without listing them in its scope. A strict rule for configuration paths would make `ari verify --all` fail on that task.

**Windows and the range.**
- `services/task-changes.ts` computes a task's window: from its base (or the integrated base, or the nearest other task's finish) to its finishing commit. For a squash it uses the parent of the start commit.
- After the history task, the finishing commit is the first commit whose record is done, `ari verify --base <ref>` works on `fork..HEAD`, plain `ari verify` also checks the commits that no remote-tracking ref holds (the unpushed range, with its own fork), and every task has an authoritative contract. A commit that starts and finishes several tasks is checked against the union of their scopes.
- `requireTask` is read today from the working tree's configuration only.

**Callers.**
- `tests/cli/memory.test.ts` pins the verify JSON keys.
- `services/run-queue/integrate.ts` reads `report.tasks` to decide whether a combined tree passes.
- `tests/cli/run-commit.test.ts` pins that, under `requireTask`, the pre-commit hook accepts ari's own done commit and refuses a mixed commit and a commit of an outside file without a task.

**Git.** Git 2.36 and later can show the remerge diff of a merge commit (`git show --remerge-diff`). That diff is what a merge changed beyond the automatic merge: an "evil merge" or a conflict resolution.

**Knowledge entries consulted:**
- ari-covers-the-run-loop-task: authority stays in git and CI. The policy is read from `<ref>`, the branch that people protect, never from the branch under test.
- mutation-checks-of-git-or-release: the coverage tests build merges, squashes and rebases in throwaway repositories with no remote, and the unpushed-range test uses a local bare repository.
- no-source-or-test-file-may: coverage is a module of its own, and the tests are two files.

## Options
<!--
Two or more ways to solve the problem, each with what it costs.
-->
**For `.ari/` paths:**
1. **Exempt only ari's state; scope-check the configuration like source.**
   - **Cost:** `ari verify --all` fails on this repository's history, and every legitimate configuration change by a person during a task fails that task's scope.
   - It also does not stop an agent, which can widen its own contract.
2. **Exempt state and configuration, narrowed to the file kinds ari writes, scope-check every other `.ari/` path, and list configuration changes in the verify report.**
   - **Cost:** a configuration change does not fail CI by itself. Its protection is the pull request review, and a CODEOWNERS entry that the documentation recommends.
3. **Keep the whole exemption.**
   - **Cost:** the hole stays open.

**For uncovered commits:**
1. **Check every commit of the range against the scope and window of the tasks in the range, with the policy from `<ref>` (or from the fork of the unpushed range).**
   - **Cost:** one `git log` over the range, one `git show` per merge, and the windows of the tasks in the range.
2. **Check only the net diff `fork..HEAD`.**
   - **Cost:** a commit outside any window would be attributed to whichever task's scope matches the path, so a change after the finish to a file in scope passes.
3. **Read `requireTask` from HEAD.**
   - **Cost:** the branch under test could turn the policy off.

## Decision
<!--
The option you chose, and why it beats the others.
-->
Option 2 for `.ari/` paths and option 1 for uncovered commits.

### The paths
A new module `services/ari-paths.ts` holds:
- `ARI_STATE_GLOBS = [".ari/tasks/*.json", ".ari/tasks/*.md", ".ari/designs/**/*.md", ".ari/knowledge/*.md"]`; a task file counts only when its name is a valid task id;
- `ARI_CONFIG_GLOBS = [".ari/config.json", ".ari/packs/*.yaml", ".ari/allowed_signers"]`;
- `isAriStatePath(path, artifacts)` and `isAriConfigPath(path)`, where `artifacts` are the artifact files that the task's pack declares under `.ari/designs/`, resolved for the task id with `artifactFile` (so a project pack may keep a non-Markdown artifact there);
- `scopedPaths(paths, artifacts)`, which keeps every path that is neither.

`scopedPaths` replaces `outsideAri` in `scopeGate`, in `checkScope` (with and without `--staged`), in `finishingCommit` and in the verify scope reproduction. Every other use of `outsideAri` stays.

### The start
`requireCleanTree` keeps its check and message for dirty paths outside `.ari/`, which it reports first. When none remain but a dirty path under `.ari/` is neither a state nor a configuration path, the start fails before it changes anything:
- message: `Task "<id>" cannot start with uncommitted files under .ari that are neither ari's state nor its configuration: <paths>`;
- hint: `Commit, move or delete them, then run '<start command>'; the scope gate checks them like any other file`.

So a stray file (an editor's swap file, a `.DS_Store`, a merge's `.orig`) is named at the start, not by a scope gate that fails on a file the task never wrote. Here `artifacts` are the ones declared by the pack of the task that is starting.

### Configuration changes
`services/verify/config-changes.ts` lists them:

```
git diff --name-only --no-renames -z fork HEAD -- .ari/config.json ':(glob).ari/packs/*.yaml' .ari/allowed_signers
```

`configChanges` is a list of `{ path: string; details: string[] }`, sorted by path. `details` stays empty in this task; the signing task fills it for `.ari/allowed_signers`. The list is filled in `--base` and in the unpushed range of local mode, and is empty elsewhere. The text output prints `configuration changed: <path>` for each path, then any detail lines indented under it, after the tasks. It never fails the run.

### Coverage
`services/verify/coverage.ts` holds `uncoveredChanges(context)`. It runs in `--base` and over the unpushed range of local mode.

**The policy.** `requireTask` is read through `parseConfig` from `fileAt(root, target, ".ari/config.json")` in `--base`, and from the fork commit of the unpushed range in local mode:
- a missing file means `false`;
- a file that does not parse fails with `Exit` tag `VerifyRefConfigInvalid`: `the configuration at <ref> cannot be read: <message>`.

When the policy is false, nothing is computed.

**The changes:**
- **Non-merge commits:** one call returns each commit's hash followed by its changed paths:
  ```
  git log --no-merges --no-renames -z --format=%x01%H --name-only fork..HEAD
  ```
- **Merge commits:** for each commit from `git rev-list --merges fork..HEAD`:
  ```
  git show --remerge-diff --no-renames --format= --name-only -z <merge>
  ```
  Git older than 2.36 makes this fail with `Exit` tag `VerifyGitTooOld`: `git <version> cannot show what merge <short> changed; ari verify --base needs git 2.36 or later`.

Paths that `isAriStatePath` (with the artifacts of every pack in use) or `isAriConfigPath` accepts are dropped.

**The windows.** `services/task-changes.ts` exports `taskWindow(input)` → `{ from: string | null; to: string }`, built from the same rules as `taskChanges`, which now uses it. `to` is the history task's finishing commit, the first commit whose record is done, so a rewrite of the final evidence cannot stretch a window. A task's window commits are `git rev-list <from>..<to>`. The tasks considered are:
- tasks done at HEAD whose finishing commit lies in the range;
- tasks active or blocked at HEAD, with `to = HEAD`.

Each task's scope is the authoritative contract's, from the history task.

**The result.** A path of commit C is covered when some considered task has C in its window and the path in its scope. Several tasks squashed into one commit cover their commit together. Every other path is an `UncoveredChange = { commit: string; path: string }`.

### The pre-commit hook
`checkScope` with `--staged`, under `requireTask` and with no active task, keeps trying `finishingCommit` first. When that does not apply and every staged path is a state or configuration path, it accepts the commit (`ok: true`, `reason: null`). Any other commit without a task is still refused with `config.requireTask is true, but no task is active in this worktree`. A record committed together with an outside file, as `tests/cli/run-commit.test.ts` pins, is still refused.

### The report and callers
**The report.** `VerifyReport` gains `configChanges` and `uncovered: UncoveredChange[]` in every mode, both empty when not computed.
- The exit code is 1 when `failed` or `uncovered` is non-empty. `failed` still lists task ids only.
- The text output prints `uncovered <short commit> <path>: no task's scope and window covers it (requireTask is true at <ref>)`, where `<ref>` is the short fork commit in local mode.
- `tests/cli/memory.test.ts` changes its expected key list to `configChanges, failed, mode, ref, tasks, uncovered`.

**The run queue.** `services/run-queue/integrate.ts` adds `uncovered: <short> <path>` entries to the verify failure reason, and fails the integration when there are any.

### Documentation and tests
**Documentation:**
- `docs/reference.md` (the verify rows, the scope section and `ari task --start`) and `docs/design.md` (Gates, Verification and Security) describe the exempt paths, the start rule, `configChanges`, `uncovered` and the hook rule.
- The README's CI row and `SECURITY.md` recommend a CODEOWNERS entry for `.ari/config.json`, `.ari/packs/` and `.ari/allowed_signers`. The owner decides branch protection; ari only documents it. The README names git 2.36 as the minimum for `ari verify --base`.
- `packages/ariadne/AGENTS.md` names `services/ari-paths.ts` as the one classification of paths under `.ari/`.

**Tests.** They assert with `toMatchObject` or mapped fields, never `toEqual` on whole entries.
- `tests/cli/scope-ari-paths.test.ts`:
  - `.ari/sneaky.test.ts` and `.ari/designs/sneaky.test.ts` fail `ari scope`, `ari scope --staged` (finishing commit with `requireTask`), `ari done` and `ari verify --base`;
  - `.ari/packs/weak.yaml` passes the scope gate and appears in `configChanges`;
  - designs, knowledge and task files stay exempt;
  - a stray `.ari/notes.txt` refuses the start with the new message, while a dirty contract or design does not;
  - under `requireTask` without a task, a commit of a note or of `.ari/config.json` is accepted, and a commit of `docs/x.md` is refused.
- `tests/services/store.test.ts` holds the predicates.
- `tests/cli/verify-coverage.test.ts`:
  - case C (`git commit --no-verify` of a docs change after the finish), under `--base` and in the unpushed range of plain `ari verify` with a local bare `origin`;
  - a squash merge of one task and of two tasks;
  - a rebase;
  - a merge of `<ref>` into the branch;
  - an evil merge whose resolution adds an uncovered file;
  - an active task's commits;
  - an ari-state-only commit and a configuration-only commit;
  - `requireTask` false at `<ref>`;
  - `requireTask` true only at HEAD.

## Acceptance criteria
<!--
One line per criterion of the contract, written as - AC-1: what must be true.
The ids must be exactly the ids of the contract's criteria.
-->
- AC-1: Only ari's state paths (.ari/tasks/<id>.json and .ari/tasks/<id>.md for a valid task id, .ari/designs/**/*.md, the artifact files that the task's pack declares under .ari/designs, and .ari/knowledge/*.md) and its configuration paths (.ari/config.json, .ari/packs/*.yaml and .ari/allowed_signers) are exempt from task scopes; every other path under .ari is checked like any file by the scope gate of ari done and ari check, by ari scope with and without --staged, by the finishing-commit rule of the pre-commit hook and by the scope gate of ari verify, so a task with scope src/** that writes .ari/sneaky.test.ts or .ari/designs/sneaky.test.ts fails ari scope, ari done and ari verify --base with 'outside the scope: <path>'
- AC-2: ari task <id> --start refuses a dirty path under .ari that is neither a state nor a configuration path with 'Task "<id>" cannot start with uncommitted files under .ari that are neither ari's state nor its configuration: <paths>' before it changes anything, and keeps today's message and order for dirty paths outside .ari
- AC-3: The verify report gains configChanges, a list of { path, details } for the configuration paths that the range changed (fork..HEAD in --base and in the unpushed range of local mode; empty elsewhere), sorted by path with empty details in this task, and the text output prints 'configuration changed: <path>' for each, without failing the run; a task that writes .ari/packs/weak.yaml passes its scope gate and appears there
- AC-4: When requireTask is true in the configuration at <ref> (not HEAD's), ari verify --base <ref> lists in uncovered every { commit, path } of a non-merge commit of fork..HEAD (against its first parent) and of the remerge diff of a merge commit (git show --remerge-diff) whose path is neither a state nor a configuration path and is not in the authoritative scope of a task whose window holds that commit (done tasks whose finishing commit lies in the range, and tasks active or blocked at HEAD from their base to HEAD); any entry makes it exit 1 and prints 'uncovered <short commit> <path>: no task's scope and window covers it (requireTask is true at <ref>)'; plain ari verify applies the same rule to its unpushed range with requireTask read at the fork commit of that range
- AC-5: A change committed with git commit --no-verify after a task's finishing commit fails ari verify --base <ref> and the unpushed range of plain ari verify when <ref> requires a task, while the commits of a finished task, a squash merge of one or several tasks, a rebase, a merge of <ref> into the branch, an active task's commits and commits that change only ari state or configuration pass; with requireTask false at <ref>, or true only in HEAD's configuration, uncovered stays empty
- AC-6: With requireTask true and no active task, ari scope --staged accepts a commit whose staged paths are all state or configuration paths, as verify's coverage does, and still refuses any other commit without a task and a finishing commit that stages a file outside the finished task's scope
- AC-7: The verify report's top-level keys become configChanges, failed, mode, ref, tasks and uncovered in every mode; the run queue treats an uncovered entry like a failing task when it verifies a combined tree
- AC-8: The existing scope, start, verify and run queue expectations still hold
- AC-9: docs/reference.md and docs/design.md describe which .ari paths are exempt from scopes, the start rule for other .ari paths, configChanges, uncovered and the requireTask rule of --base and of the unpushed range, and recommend a CODEOWNERS entry for .ari/config.json, .ari/packs/ and .ari/allowed_signers; the README says that ari verify --base needs git 2.36 or later; the command drift test passes

## Scope
<!--
The files and areas the change touches and what it leaves alone; keep it inside the contract's scope.
-->
**Touches:**
- the new `services/ari-paths.ts`, and `services/store.ts` for re-exports if needed;
- `services/gates.ts` (`scopeGate`), `services/workflow.ts` (`requireCleanTree`) and `services/hooks/scope.ts`;
- `services/verify/`: new `coverage.ts` and `config-changes.ts`, the scope reproduction and the report;
- `services/task-changes.ts` (`taskWindow`), `services/task-history.ts` and `services/repo.ts`;
- `services/run-queue/integrate.ts`;
- `commands/gates.ts`, only if the `ari scope` output needs it;
- `commands/memory/verify.ts`: the new lines;
- the two new test files, `tests/services/store.test.ts`, and the key list in `tests/cli/memory.test.ts`;
- the reference, the design document, the README, `packages/ariadne/AGENTS.md` and `SECURITY.md`.

**Leaves alone:**
- the agent write policy;
- regression test discovery;
- replay;
- `ari verify --all`, which gets no coverage check because history before `requireTask` was set would fail;
- signing.

The verify suites of the two earlier tasks, the existing verify suites, the run-queue integration and commit tests and `tests/services/workflow.test.ts` are locked.

## Risks and open questions
<!--
What could go wrong and what you could not settle; write None if nothing.
-->
- **Configuration changes do not fail CI.** The owner might want `ari verify --base` to fail, not just list, when the range changes `.ari/config.json`, a pack or `.ari/allowed_signers`. Failing would block every legitimate configuration change in a pull request unless ari gains signed configuration decisions, which the owner kept out of scope. This design lists them and recommends CODEOWNERS. That choice is the owner's to revisit.
- **Bots fail under `requireTask`.** A dependency-bump pull request from a bot has no task, so it fails `ari verify --base` when `<ref>` requires a task. That is what `requireTask` means. The documentation says so: a repository that takes such pull requests keeps `requireTask` off, or starts a task for them.
- **Large ranges.** The window computation per task is linear in the commits of the range; the merge diff costs one `git show` per merge.
- **Shallow clones.** A clone that misses the fork already fails in the history task with `VerifyHistoryMissing` and the full-history hint; coverage adds no new requirement.
