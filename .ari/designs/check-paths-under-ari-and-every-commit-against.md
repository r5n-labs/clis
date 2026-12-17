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

**2. Commits that belong to no task are never checked, even with `requireTask: true`.** Verify only checks changes that fall in a task's window. The pre-commit hook enforces `requireTask`, but `git commit --no-verify` skips it. I reproduced this (case C of the review): a task finished, and then a docs change committed with `--no-verify` passes `ari verify --base <ref>`, `--all` and plain `ari verify`. The hook and verify also disagree the other way: under `requireTask` the hook refuses a commit that only records a note or edits the configuration, which verify would accept.

## Context
<!--
What already exists that this design has to respect.
List the committed knowledge entries you consulted by id, one per line: - <id>: why it matters (find them with ari memory --search <words>). Never cite a local: entry or copy its text; designs are committed.
-->
**Where the exemption is used today.** `outsideAri` and `isAriPath` (`services/store.ts`) serve two purposes:
- **Scope checks:**
  - `scopeGate` in `services/gates.ts` (`ari done` and `ari check`);
  - `checkScope` and `finishingCommit` in `services/hooks/scope.ts` (`ari scope`, and with `--staged` the pre-commit hook);
  - `scopeOutcome` in `services/verify/scope.ts`, the scope gate of verify, which `plannedGate` in `services/verify/reproduce.ts` (a task whose evidence holds a scope gate) and `unfinishedFindings` in `services/verify.ts` (an unfinished task without one) call.
- **The start:** `requireCleanTree` in `services/workflow.ts` lets a task start with dirty paths under `.ari/` only, because records, contracts and designs are dirty then. Its message, `Task "<id>" cannot start with uncommitted changes outside .ari: <paths>`, is pinned by `tests/services/workflow.test.ts`.
- **The run queue's second verify:** `treeDiffers` in `services/run-queue/integrate.ts` decides whether the queue runs `ari verify --base` again on the committed tree, and today ignores every difference under `.ari/`, so a stray `.ari/` file that the agent writes after its own `ari done` lands without the second verify.
- **Other purposes, which this task leaves alone:** the regression test files in `services/regression.ts`, `scopedTestHashes` in `services/gates.ts`, `services/knowledge.ts`, `services/replay.ts`, `services/run-queue/worktree.ts`, the `.ari/` prefix of `changedOutsideAri` in `services/run-queue/integrate.ts` (it only fills the report's `changed`), `windowChanges` as `services/verify/recompute.ts` uses it for the regression gate's test files, and the agent write policy, where `services/hooks/write-policy.ts` lets agents write only `.ari/tasks/*.md` and `.ari/designs/**`.

**What ari writes under `.ari/`:**
- records and contracts in `.ari/tasks/`;
- designs in `.ari/designs/`: the built-in packs and this repository's `autonomous` pack declare `.ari/designs/{id}.md`, and a project pack may declare another artifact path, resolved for a task by `artifactFile` (`services/artifact-gate.ts`), which `ari task --new` scaffolds when the gate has sections;
- knowledge entries in `.ari/knowledge/<id>.md`;
- the configuration in `.ari/config.json`, written by `ari install` and `ari agents add`, with project packs in `.ari/packs/<name>.yaml`;
- `.ari/allowed_signers`, which the signing task adds.

Snapshots, ledgers and the journal live in the git directory.

**History of this repository.** The squash commit of task `order-and-group-tasks-with-priority-and-labels` changed `.ari/config.json` and `.ari/packs/autonomous.yaml` without listing them in its scope. A strict rule for configuration paths would make `ari verify --all` fail on that task.

**Verify after the two earlier tasks of this branch.**
- `services/verify/selection.ts` builds the `--base` window (`target` is the resolved `<ref>`, `fork` the merge base, `commits` the set `fork..HEAD`), and `services/verify/local.ts` the pre-push window over the unpushed commits, whose `target` and `fork` are the merge base of their boundary; `fork` is null when those commits share no history with a remote-tracking ref. `--all` has neither.
- `services/verify/authority.ts` gives every task its `TaskHistory` from git: the versions of its record, the authority record, `started` (the first version with a base), `finish` (the first done version, so rewriting the final evidence cannot move it), `commits` for a done task, and the frozen values (`frozen.base`, `frozen.contractHash`, after accepted changes).
- `services/task-changes.ts` `taskChanges` computes a task's window from that: from its base (or the merge base with `target`, or the nearest other task's finish, or the parent of the start commit after a rebase or squash) to its finishing commit, or to `HEAD` (and the working tree in local mode) for an unfinished task. A done task already merged into `target` intersects two diffs instead (`mergedChanges`).
- `reproducedTask` (`services/verify/reproduce.ts`) picks the authoritative contract: the working tree's when it hashes to the frozen hash, otherwise the one at the authority commit. `services/verify/reference.ts` reads the pack and configuration at a commit once per run (`gatesOf`) and picks the reference pair whose gates hash is the frozen one (`chosenPair`).
- A squash commit that starts and finishes several tasks is checked against the union of their scopes (`companionScopes`).
- Verify decides before it runs: every verdict that needs no command is computed before the first command.
- `requireTask` is read only from the working tree's configuration, by the pre-commit hook.

**Callers.**
- `tests/cli/memory.test.ts` pins the verify JSON keys; `tests/cli/verify-unpushed.test.ts` (locked) pins `ref: null` in local mode with `toMatchObject`.
- `services/run-queue/integrate.ts` reads `report.tasks` to decide whether a combined tree passes.
- `tests/cli/run-commit.test.ts` (locked) pins that, under `requireTask`, the pre-commit hook accepts ari's own done commit and refuses a mixed commit and a commit of an outside file without a task.

**Git.** Git 2.36 and later show the remerge diff of a merge commit (`git show --remerge-diff`): what the merge changed beyond the automatic merge, an "evil merge" or a conflict resolution. I checked with git 2.54: a clean merge shows nothing, a conflict resolution shows the resolved path, and a file added during `git merge --no-commit` shows that file. For a merge with more than two parents git prints `Skipping remerge-diff for octopus merges` and no path. A path may hold any byte but NUL, so a log whose commits are marked in the same stream as the paths (`--format=%x01%H --name-only`) can be fooled: a file named `\x01` or `\x01<hash>` starts a false commit. `git log -z --format=%H --raw --no-renames` instead writes each commit as `<hash>\0`, then for each changed path a raw entry that starts with `:` (with a newline before the first) and the path, each ended by `\0`; with `-c` a merge's entries start with `::` after an empty field. Read by position, every path is the field after its own entry, so no file name can pose as a commit. `git log` hides the diff of a root commit when `log.showRoot` is false, unless `--root` is passed.

**Knowledge entries consulted:**
- ari-covers-the-run-loop-task: authority stays in git and CI, so the policy is read from `<ref>`, the branch that people protect, never from the branch under test.
- mutation-checks-of-git-or-release: the coverage tests build merges, squashes and rebases in throwaway repositories with no network remote; the unpushed-range test uses a local bare repository.
- no-source-or-test-file-may: path classification and coverage are modules of their own, and the tests are two new files.
- a-contract-scope-glob-such-as: the scope lists `services/verify.ts` beside `services/verify/**`, because the report is assembled there.
- verify-forgery-test-ts-pins-the: the `SECURITY.md` edits keep the phrases "`ari verify` takes on trust" and "files that git ignores".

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
   - **Cost:** one `git log` over the range, one `git show` per merge, the records at `HEAD` and the windows of the tasks that can cover a commit.
2. **Check only the net diff `fork..HEAD`.**
   - **Cost:** a commit outside any window would be attributed to whichever task's scope matches the path, so a change after the finish to a file in scope passes.
3. **Read `requireTask` from HEAD.**
   - **Cost:** the branch under test could turn the policy off.

**For a merge that git cannot show a remerge diff for (more than two parents, or git older than 2.36):**
1. **Fail the run with a tagged error that says why.** Cost: a repository that requires a task cannot use octopus merges in a checked range.
2. **List every path that differs from some parent.** Cost: every path that a merged task branch changed is listed, because the merge commit lies in no task's window, so an honest octopus merge fails with dozens of entries.
3. **Skip such merges.** Cost: an evil octopus merge passes.

## Decision
<!--
The option you chose, and why it beats the others.
-->
Option 2 for `.ari/` paths, option 1 for uncovered commits and option 1 for merges without a remerge diff: an error that names the cause is clearer than a flood of entries, and fails closed.

### The paths
A new module `services/ari-paths.ts` is the one classification of paths under `.ari/`:
- `ARI_STATE_GLOBS = [".ari/tasks/*.json", ".ari/tasks/*.md", ".ari/designs/**/*.md", ".ari/knowledge/*.md"]`; a task file counts only when its name without the extension is a valid task id (`isTaskId`), so `.ari/tasks/.x.json` does not;
- `ARI_CONFIG_GLOBS = [".ari/config.json", ".ari/packs/*.yaml", ".ari/allowed_signers"]`;
- `designArtifacts(pack, id)`: the paths of the pack's artifact gates resolved for the task with `artifactFile`, kept only when they lie under `.ari/designs/` (an artifact anywhere else must be in the scope like any file); empty for a null pack;
- `isAriStatePath(path, artifacts)` (a state glob, or one of the given artifacts) and `isAriConfigPath(path)`;
- `scopedPaths(paths, artifacts)`, which keeps every path that is neither, and `strayAriPaths(paths, artifacts)`, the paths under `.ari/` that are neither.

The narrowing is by directory and file kind. The pack and knowledge globs take any file name, also one that is not a task id or starts with a dot, such as `.ari/packs/.x.yaml` or `.ari/knowledge/Not_An_Id.md`, although ari reads packs and knowledge only through names that are ids (`idsWithExtension` in `services/store.ts`). That is deliberate: AC-1 names these globs as exempt, and such a file is YAML or Markdown, which no test runner or bundler executes, as for any `.ari/designs/**/*.md`. Only the task files are narrowed to valid task ids, because AC-1 says so and a `.json` name is what a tool might read.

`scopedPaths` replaces `outsideAri` in the four scope checks. Each takes the artifacts of the task it checks, from the pack it already judges with:
- `scopeGate`: the stage's pack (`StageInput.pack`);
- `checkScope` with an active task: the task's pack resolved from the working tree's packs; when a project pack cannot be read, no artifact (so a stray file there is still checked);
- `finishingCommit`: the pack of the staged contract, resolved the same way;
- `scopeOutcome`: the reference pack (`chosenPair(references)`) of the task, which `planTask` passes to `plannedGate` and `unfinishedFindings`.

So a task with scope `src/**` that writes `.ari/sneaky.test.ts` or `.ari/designs/sneaky.test.ts` fails: `ari scope` lists the path under `outside`, the scope gate of `ari done` and `ari check` lists it in its details, and verify's scope gate reports `outside the scope: <path>`. `.ari/packs/weak.yaml` stays exempt and shows in `configChanges`. Every other use of `outsideAri` and `isAriPath` stays as it is.

### The start
`requireCleanTree(root, id, artifacts)` keeps its check and message for dirty paths outside `.ari/`, which it reports first, with the hidden-file hint. When none remain but `strayAriPaths` finds a dirty path under `.ari/` (the artifacts are those of the pack of the task that is starting), the start fails before it writes anything, because `startTask` calls it before `updateRecord`:
- message: `Task "<id>" cannot start with uncommitted files under .ari that are neither ari's state nor its configuration: <paths>`, with at most ten paths and `and <n> more`, as today;
- hint: `Commit, move or delete them, then run '<start command>'; the scope gate checks them like any other file`;
- `_tag` `TaskStrayAriFiles`, so a caller can tell it from the dirty-tree refusal.

So a stray file (an editor's swap file, a `.DS_Store`, a merge's `.orig`) is named at the start, not by a scope gate that fails on a file the task never wrote.

### Configuration changes
`services/verify/config-changes.ts` lists them, kept through `isAriConfigPath`:
- in `--base` with one call, `git diff --name-only --no-renames -z <fork> <head> -- .ari`;
- in local mode from the unpushed commits (`<head> --not --remotes`), through the positional log reader below with `-c`, so a merge counts with the paths that differ from every parent, and a pushed upstream that the branch merged cleanly before pushing adds none;
- in local mode also from each unpushed two-parent merge's remerge diff (`remergePaths` in `services/verify/commit-paths.ts`, which coverage uses too), when git is 2.36 or later: a merge that keeps the branch's `.ari/config.json` over a stricter pushed one equals its first parent there, so `-c` misses it, while the remerge diff shows that the resolution departed from the automatic merge. On older git the list falls back to `-c` alone, because the list is advisory and must not fail the run.

`configChanges` is a list of `ConfigChange = { path: string; details: string[] }`, sorted by path. `details` stays empty in this task; the signing task fills it for `.ari/allowed_signers`. The list is filled in `--base` and in local mode when the unpushed range has a fork, and is empty elsewhere (`--all`, local mode without unpushed commits or without a fork). The text output prints `configuration changed: <path>` for each path, then any detail lines indented under it, after the tasks. It never fails the run.

### Coverage
`services/verify/coverage.ts` exports `coverage(context, label, selected)` → `{ uncovered, tasks }`, where `label` carries the verify command and the `<ref>` that the user passed in `--base` (null in local mode, where the short fork commit names the policy), and `selected` holds the ids that verify selected. It runs in `--base`, and in local mode when the unpushed range has a fork; elsewhere both lists are empty. Verify calls it after it selects the tasks and before it plans them.

**The range.** `--base` checks `fork..HEAD`. Local mode checks only the unpushed commits, `<head> --not --remotes`, the set that `unpushedBoundary` bounds: after `git pull` merged a pushed upstream, the fork of those commits is still the old fork, and `fork..HEAD` would hold commits that are already on the remote, which the person pushing neither wrote nor can fix.

**The policy.** `requireTask` is read with `parseConfig` from `.ari/config.json` at the window's `target` (the resolved `<ref>` in `--base`, the fork of the unpushed range in local mode), through `fileAt`, never from `HEAD` or the working tree:
- a missing file means `false`;
- a file that does not parse fails with `Exit` tag `VerifyRefConfigInvalid`: `the configuration at <label> cannot be read: <message>`.

When the policy is false, nothing more is read.

**The changes.**
- **Non-merge commits:** one call, `git log --no-merges --root --no-renames --no-show-signature -z --format=%H %P --raw <range>`, read by position in `services/verify/commit-paths.ts` (`commitPaths`, which `configChanges` also uses with `-c`): a field that starts with `:` (after an optional newline) is a raw entry and the next field is its path, whatever bytes it holds; any other non-empty field must be a full commit id followed by its parents' full ids, and anything else fails the run with an error that names the git command, so an unexpected layout fails closed.
- **Merge commits:** `git rev-list --merges --parents <range>`. A merge with more than two parents fails with `Exit` tag `VerifyOctopusMerge`: `merge <short> joins <n> parents; git shows what a merge changed beyond the automatic merge only for two, so verify cannot tell which task covers it`, hint `Merge the branches one at a time, then run '<the same verify command>' again`. When the range holds a merge, `git version` is read once; below 2.36 the run fails with `Exit` tag `VerifyGitTooOld`: `git <version> cannot show what merge <short> changed beyond the automatic merge; ari verify needs git 2.36 or later while requireTask is true at <label>`. Then for each merge `git show --remerge-diff --no-renames --no-show-signature --format= --name-only -z <merge>`.
- The log, the remerge diff, the staged files of the pre-commit hook and the run queue's tree diffs (`treeDiffers` and `changedOutsideAri`) pass `--ignore-submodules=untracked` (`MOVED_SUBMODULES` in `services/repo.ts`, which the scope gate's diffs already use), so a moved submodule counts even when `.gitmodules` or `diff.ignoreSubmodules` says `ignore = all`; without it git leaves the gitlink out, and a staged move would look like an empty commit that the hook accepts.
- Paths that `isAriConfigPath` or `isAriStatePath(path, [])` accepts are dropped. A non-Markdown artifact under `.ari/designs/` stays and is covered like a scope path by its own task, below.
- The deletion log of `services/verify/deleted.ts` uses the same positional reader (`deletedPaths`, with `--format=%H %P` for the parents) instead of splitting on a `\x01` marker, so a deleted `.ari/tasks/\x01.json` cannot cut the header off the commit that deletes a done record beside it.

**The tasks that cover.** Coverage reads the records at `HEAD` from git (`taskFilesAt` of `services/verify/selection.ts`, then `recordAt` per record, an unreadable one covering nothing) and computes each candidate's `TaskHistory` from its `HEAD` record, not from the working tree's, which differs in local mode. It considers:
- tasks done at `HEAD` whose record is done in some version of the range: the finishing commit is the first done version of the same incarnation that lies in the range and whose commit has no parent that already holds that incarnation done (so a notes-only change of a task done at the fork finishes nothing and covers nothing), and the start commit the first started version that the finishing commit descends from (`git merge-base --is-ancestor`), not `history.finish` and `history.started`. `recordVersions` lists versions in `git log --topo-order --reverse` order, which puts a merge's first-parent side first; for a pull request's merge commit whose first parent is `<ref>` after `<ref>` took the task as a squash merge, `history.finish` is the squash commit outside the range, and the task's own commits would be uncovered. To avoid a history per done task, only the records that some commit of `fork..HEAD` wrote are read (`git log -m --full-history --name-only fork..HEAD -- .ari/tasks/*.json`); the finishing commit is one of the commits that `recordVersions` lists, so it wrote the record. A diff between the fork and `HEAD` would not do: after `<ref>` took the branch's task as a squash merge and the branch merged `<ref>` back, the record is the same at both ends while the original commits, finish included, are still in the range;
- tasks active or blocked at `HEAD`.

**Covering tasks that verify does not select.** A task done in the range has a record that changed there, so verify selects it. An unfinished task whose record and contract did not change in the range, such as one that `<ref>` already holds active, is not selected, yet its window runs from the fork to `HEAD`, so it would cover any commit of a later branch that falls in its scope without the report naming it. Restricting covers to selected tasks would contradict AC-4, which counts every task active or blocked at `HEAD`. So for each change that no selected task covers, the unselected tasks that cover it are returned in `tasks`, and verify selects them too: they appear in the report's `tasks`, their scope gate judges their window (so a change outside their scope there fails them), and a reviewer sees which task a commit that names no task was charged to.

**The windows.** `services/task-changes.ts` exports `taskWindow(input)` → `{ from, to, within } | { problem }`, built from the same rules as `taskChanges`, which now uses it: `from` is where the window starts (the base, the merge base with `target`, the nearest other finish, or the parent of the start commit), `to` is the finishing commit (or `HEAD` for an unfinished task), and `within` is the second lower bound of a task already merged into `target`, whose files `taskChanges` intersects, or null. `taskChanges` keeps its results byte for byte. Coverage passes the record with `base` set to `frozen.base`, the commits above (the history's `commits` for an unfinished task) and the history's `started`, `workingTree: false`, and as other finishes those of the other considered done tasks; a window with a problem covers nothing. A task's window commits are `git rev-list <from>..<to>`.

**Scope and artifacts.** Each considered task covers with the authoritative contract's scope: the contract at `HEAD` when it hashes to `frozen.contractHash`, otherwise the one at the authority commit, otherwise none (it covers nothing). Its artifacts are `designArtifacts` of its pack at `HEAD`, through `artifactsAt` in `services/verify/reference.ts` (`gatesOf`, then `designArtifacts`). Verify's scope gate uses the same helper for a squash commit that starts and finishes several tasks: `companionScopes` returns each companion's artifacts under its pack at the squash commit with its scope, so one task's design artifact does not fail the other's gate.

**The result.** A path of commit C is covered when some considered task has C in its window and the path in its scope or among its artifacts. Several tasks squashed into one commit cover their commit together. Every other path is an `UncoveredChange = { commit: string; path: string }`, ordered by the position of its commit in `git rev-list --topo-order --reverse <fork>..<head>` (`startPositions`), then by path. All of it is computed before the first command runs.

### The pre-commit hook
`checkScope` with `--staged`, under `requireTask` and with no active task, keeps trying `finishingCommit` first. When that does not apply and `scopedPaths(staged, [])` is empty, so every staged path is a state or configuration path (or nothing is staged), it accepts the commit (`ok: true`, `reason: null`, `task: null`, `checked: []`), as coverage accepts such a commit outside every window. Any other commit without a task is still refused with `config.requireTask is true, but no task is active in this worktree`. A done record committed together with an outside file, as `tests/cli/run-commit.test.ts` pins, is still refused by `finishingCommit`. Plain `ari scope` without `--staged` keeps its rule.

### The report and callers
**The report.** `VerifyReport` gains `configChanges: ConfigChange[]` and `uncovered: UncoveredChange[]` in every mode, both empty when not computed, so its keys are `configChanges, failed, mode, ref, tasks, uncovered`.
- `ari verify` exits 1 when `failed` or `uncovered` is non-empty. `failed` still lists task ids only.
- The text output prints, after the tasks and the configuration changes, `uncovered <short commit> <path>: no task's scope and window covers it (requireTask is true at <ref>)`. In local mode, where the report's `ref` stays null, the text says `(requireTask is true at the fork of the unpushed commits)`. Every line goes through `escapeHidden`, as today. "No task to verify" is printed only when all three lists are empty.
- `tests/cli/memory.test.ts` changes its expected key list to `configChanges, failed, mode, ref, tasks, uncovered`.

**The run queue.** `services/run-queue/integrate.ts` gets a private `verifyFailures(report)`: the details of the failing tasks as today, then `uncovered: <short commit> <path>` per entry. A failing task or an uncovered entry fails the integration with the reason it builds today. When that verify throws one of coverage's refusals (`COVERAGE_REFUSALS`: `VerifyOctopusMerge`, `VerifyGitTooOld`, `VerifyRefConfigInvalid`), the queue turns it into a `verify` step failure of that task, `verify cannot judge the combined tree of <branch>: <message>; <hint>; reproduce it with 'ari verify --base <tip>' in <worktree>, fix it there and commit, then run 'ari run --all' again`, instead of letting it end the whole run with the lease left in `integration` without a reason. `treeDiffers` counts every difference between the checked tree and the committed one except ari's state (`isAriStatePath(path, [])`), so a stray `.ari/` file or a configuration change after the agent's own `ari done` makes the queue verify again; a design artifact under `.ari/designs/` that is not Markdown also counts, which only costs a verify that passes.

### Documentation and tests
**Documentation:**
- `docs/reference.md`: the verify row (the new keys and exit rule), `ari scope` (which `.ari/` paths are exempt and the `--staged` rule without a task), `ari task <id> --start` (the start rule), the run-queue sentence on `ari scope --staged`, and in What verify trusts new paragraphs **Configuration changes** and **Commits outside every task** with the policy, the windows, the merge rules and the errors.
- `docs/design.md`: the `scope` row of Gates, the start row of Lifecycle, the scope paragraph and a coverage paragraph under Verification, and Security with the CODEOWNERS recommendation.
- The README's CI row and `SECURITY.md` recommend a CODEOWNERS entry for `.ari/config.json`, `.ari/packs/` and `.ari/allowed_signers`; the owner decides branch protection, ari only documents it. The README names git 2.36 as the minimum for `ari verify --base`.
- `packages/ariadne/AGENTS.md` names `services/ari-paths.ts` as the one classification of paths under `.ari/`.

**Tests**, written first and failing on the current code. They assert with `toMatchObject` or mapped fields, never `toEqual` on whole entries.
- `tests/cli/scope-ari-paths.test.ts`:
  - `.ari/sneaky.test.ts` and `.ari/designs/sneaky.test.ts` fail `ari scope`, `ari scope --staged` (an active task, and the finishing commit under `requireTask`), `ari done` and `ari verify --base`;
  - `.ari/packs/weak.yaml` passes the scope gate and appears in `configChanges`;
  - designs, knowledge, contracts and records stay exempt, and a non-Markdown artifact that a project pack declares under `.ari/designs/` is exempt for its own task only;
  - a squash commit that finishes a task of a pack with a non-Markdown artifact and a docs task passes `ari verify --base`;
  - a stray `.ari/notes.txt` refuses the start with the new message and `_tag` and leaves the task ready, while a dirty contract or design does not, and a dirty file outside `.ari/` still gets today's message first;
  - under `requireTask` without a task, a staged note or `.ari/config.json` is accepted, and `docs/x.md` and a staged move of an ignored submodule are refused;
  - the run queue verifies again, and keeps the task in integration, when its agent writes `.ari/sneaky.test.ts` or moves an ignored submodule after its own `ari done`.
- `tests/services/store.test.ts` holds the predicates of `services/ari-paths.ts`.
- `tests/cli/verify-coverage.test.ts`:
  - case C (`git commit --no-verify` of a docs change after the finish), under `--base` with the text line, and in the unpushed range of plain `ari verify` with a local bare `origin`;
  - a commit that also adds files named `\x01`, `\x01<hash of a covered commit>` and `\n:sneaky`: every path of it is listed at it, in `--base` and in plain `ari verify`;
  - a commit that deletes a done task's record and contract together with `.ari/tasks/\x01.json`: `--all` and `--base` still report the deletion;
  - a submodule whose `.gitmodules` entry says `ignore = all`, moved by a commit and by a merge resolution: listed at both;
  - a finished task, a squash merge of one task and of two tasks, a rebase, a clean merge of `<ref>` into the branch, an active task's commits, a state-only and a configuration-only commit: `uncovered` is empty;
  - a task that `<ref>` already holds active and that covers a commit naming no task: it appears in `tasks`;
  - an evil merge whose resolution adds a file, listed at the merge commit;
  - an octopus merge (`VerifyOctopusMerge`), git older than 2.36 through a `git` shim on the subprocess `PATH` that only answers `version` (`VerifyGitTooOld`), and an unreadable configuration at `<ref>` (`VerifyRefConfigInvalid`);
  - `requireTask` false at `<ref>`, and true only at `HEAD`: `uncovered` empty;
  - a branch that merges `<ref>` back after `<ref>` took its finished task as a squash merge passes, and so does a merge commit whose first parent is `<ref>` after the squash merge;
  - the run queue fails the integration of a task branch that holds an octopus merge at its verify step and integrates the next task;
  - a task done at `<ref>` whose record the range changes only in its notes covers nothing: a commit in its scope is listed, in `--base` and in plain `ari verify`;
  - plain `ari verify`: a merged, pushed upstream adds nothing to `uncovered` or `configChanges`, an unpushed configuration change is listed, an unpushed merge that keeps the branch's `.ari/config.json` over a pushed change is listed, and `requireTask` true only in an unpushed commit lists nothing;
  - the report keys in all three modes, `configChanges` in `--base`;
  - `ari run --all` under `requireTask`, whose agent commits a docs file after its own finishing commit: the task stays in integration with `uncovered: <short commit> docs/sneak.md` in its reason.

## Acceptance criteria
<!--
One line per criterion of the contract, written as - AC-1: what must be true.
The ids must be exactly the ids of the contract's criteria.
-->
- AC-1: Only ari's state paths (`.ari/tasks/<id>.json` and `.ari/tasks/<id>.md` for a valid task id, `.ari/designs/**/*.md`, the artifact files that the task's pack declares under `.ari/designs`, and `.ari/knowledge/*.md`) and its configuration paths (`.ari/config.json`, `.ari/packs/*.yaml` and `.ari/allowed_signers`) are exempt from task scopes; every other path under `.ari` is checked like any file by the scope gate of `ari done` and `ari check`, by `ari scope` with and without `--staged`, by the finishing-commit rule of the pre-commit hook and by the scope gate of `ari verify`, so a task with scope `src/**` that writes `.ari/sneaky.test.ts` or `.ari/designs/sneaky.test.ts` fails `ari scope` and `ari done`, which list the path as outside the scope, and `ari verify --base` with `outside the scope: <path>`.
- AC-2: `ari task <id> --start` refuses a dirty path under `.ari` that is neither a state nor a configuration path with `Task "<id>" cannot start with uncommitted files under .ari that are neither ari's state nor its configuration: <paths>` before it changes anything, and keeps today's message and order for dirty paths outside `.ari`.
- AC-3: The verify report gains `configChanges`, a list of `{ path, details }` for the configuration paths that the range changed (`fork..HEAD` in `--base` and in the unpushed range of local mode; empty elsewhere), sorted by path with empty details in this task, and the text output prints `configuration changed: <path>` for each, without failing the run; a task that writes `.ari/packs/weak.yaml` passes its scope gate and appears there.
- AC-4: When `requireTask` is true in the configuration at `<ref>` (not HEAD's), `ari verify --base <ref>` lists in `uncovered` every `{ commit, path }` of a non-merge commit of `fork..HEAD` (against its first parent) and of the remerge diff of a merge commit (`git show --remerge-diff`) whose path is neither a state nor a configuration path and is not in the authoritative scope of a task whose window holds that commit (done tasks whose finishing commit lies in the range, and tasks active or blocked at HEAD from their base to HEAD); any entry makes it exit 1 and prints `uncovered <short commit> <path>: no task's scope and window covers it (requireTask is true at <ref>)`; plain `ari verify` applies the same rule to its unpushed range with `requireTask` read at the fork commit of that range; while it applies, a merge with more than two parents fails with `VerifyOctopusMerge`, and a merge in the range on git older than 2.36 with `VerifyGitTooOld`.
- AC-5: A change committed with `git commit --no-verify` after a task's finishing commit fails `ari verify --base <ref>` and the unpushed range of plain `ari verify` when `<ref>` requires a task, while the commits of a finished task, a squash merge of one or several tasks, a rebase, a merge of `<ref>` into the branch, an active task's commits and commits that change only ari state or configuration pass; with `requireTask` false at `<ref>`, or true only in HEAD's configuration, `uncovered` stays empty.
- AC-6: With `requireTask` true and no active task, `ari scope --staged` accepts a commit whose staged paths are all state or configuration paths, as verify's coverage does, and still refuses any other commit without a task and a finishing commit that stages a file outside the finished task's scope.
- AC-7: The verify report's top-level keys become `configChanges`, `failed`, `mode`, `ref`, `tasks` and `uncovered` in every mode; the run queue treats an uncovered entry like a failing task when it verifies a combined tree.
- AC-8: The existing scope, start, verify and run queue expectations still hold.
- AC-9: `docs/reference.md` and `docs/design.md` describe which `.ari` paths are exempt from scopes, the start rule for other `.ari` paths, `configChanges`, `uncovered` and the `requireTask` rule of `--base` and of the unpushed range, and recommend a CODEOWNERS entry for `.ari/config.json`, `.ari/packs/` and `.ari/allowed_signers`; the README says that `ari verify --base` needs git 2.36 or later; the command drift test passes.

## Scope
<!--
The files and areas the change touches and what it leaves alone; keep it inside the contract's scope.
-->
**Touches:**
- the new `services/ari-paths.ts`; `services/store.ts` only if a constant has to move there;
- `services/gates.ts` (`scopeGate`), `services/workflow.ts` (`requireCleanTree` and its caller) and `services/hooks/scope.ts`;
- `services/verify/`: the new `coverage.ts`, `commit-paths.ts` and `config-changes.ts`, `scope.ts` and `reproduce.ts` (the artifacts), `reference.ts` (`artifactsAt`), `selection.ts` (the task-file listings it exports), `context.ts` (`hasRange`, `UNFINISHED`, `RangedWindow`); and `services/verify.ts` (the report and the covering tasks it selects);
- `services/task-changes.ts` (`taskWindow`), and `services/task-history.ts` or `services/repo.ts` only for a small git helper;
- `services/run-queue/integrate.ts` (`verifyFailures` and `treeDiffers`);
- `commands/memory/verify.ts` (the exit rule and the new lines); `commands/gates.ts` only if the `ari scope` output needs it;
- the two new test files, `tests/services/store.test.ts`, the key list in `tests/cli/memory.test.ts`, and `tests/helpers/` for shared fixtures;
- the reference, the design document, the README, `packages/ariadne/AGENTS.md` and `SECURITY.md`.

**Leaves alone:**
- the agent write policy;
- regression test discovery and the regression gate's test files;
- replay;
- `ari verify --all`, which gets no coverage check and no configuration list, because history from before `requireTask` was set would fail and it has no fork;
- signing.

The verify suites of the two earlier tasks, the existing verify suites, the run-queue integration and commit tests and `tests/services/workflow.test.ts` are locked.

## Risks and open questions
<!--
What could go wrong and what you could not settle; write None if nothing.
-->
- **Configuration changes do not fail CI.** The owner might want `ari verify --base` to fail, not just list, when the range changes `.ari/config.json`, a pack or `.ari/allowed_signers`. Failing would block every legitimate configuration change in a pull request unless ari gains signed configuration decisions, which the owner kept out of scope. This design lists them and recommends CODEOWNERS. That choice is the owner's to revisit.
- **A pack can exempt its own artifact paths.** A project pack may declare a non-Markdown artifact under `.ari/designs/`, and that file is then exempt for the task that uses the pack. A branch that adds such a pack shows it in `configChanges`, which is where a reviewer sees it.
- **Bots and conflict merges fail under `requireTask`.** A dependency-bump pull request from a bot has no task, and a merge whose conflict resolution changes a path needs a task whose window holds the merge and whose scope covers the path, so both fail `ari verify --base` when `<ref>` requires a task. That is what `requireTask` means, and the pre-commit hook already refuses a conflicted merge commit without a task. The documentation says so: a repository that takes such pull requests keeps `requireTask` off, or starts a task for them.
- **Octopus merges cannot be checked.** A repository that requires a task gets `VerifyOctopusMerge` for an octopus merge in the range and must merge one branch at a time.
- **An unfinished task on `<ref>` covers later branches.** A task that `<ref>` holds active covers, from the fork, any commit of a later branch in its scope. Verify names it in `tasks` and runs its scope gate over the range, but does not fail the commit; a long-lived active task on a protected branch therefore widens what a pull request may change without a task of its own. Failing such commits would contradict AC-4, which counts every task active at `HEAD`; the owner may want to revisit that rule.
- **Cost.** Coverage reads every record at `HEAD` once and computes the history and window of each task that can cover a commit, plus one `git log`, one `git rev-list` and one `git show` per merge. It runs only when `<ref>` requires a task. An unfinished task that it adds to the verified set costs that task's checks.
- **The pre-push hook without a fork.** When the unpushed commits share no history with any remote-tracking ref, there is no fork to read the policy from, so plain `ari verify` lists no uncovered commit there; CI's `--base` still does.
- **Shallow clones.** A clone that misses the fork already fails with `VerifyHistoryMissing` and the full-history hint; coverage adds no new requirement.
