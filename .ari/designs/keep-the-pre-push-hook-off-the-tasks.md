# Keep the pre-push hook off the tasks that a merged base branch finished

## Problem

Plain `ari verify`, the pre-push hook, refuses to push every branch that merged develop after #226 landed there as squash dee2f544. The branch's own commits are fine, CI passes them with `--base`, and the only way past the hook is `--no-verify`, which this repository's rules forbid.

dee2f544 finished a task that an earlier squash, 93625fdf, had started and left blocked. Two done tasks that develop alone finished then fail their scope gate:

1. The task that spans the two squashes (`build-release-unit-binaries-in-the-release-workflow`). Its window runs from its base to dee2f544, so it is blamed for everything develop gained in between, such as the files of #224.
2. The task that dee2f544 both started and finished (`recover-an-interrupted-placeholder-and-keep-release-binaries`). The spanning task did not start in dee2f544, so its scope does not count there, and its paths fall outside the union.

## Context

- `services/verify/local.ts` picks what the hook judges. For a branch that merged other pushed work the fork is the merge base, so every record that the merge brought in counts as changed. `broughtInUnchanged` already leaves out an unfinished task whose record and contract came unchanged from the merged side; a done task always stays selected.
- `isPushedSquash` judges a done task by its squash commit alone, but only when one commit both starts and finishes it.
- `services/verify/scope.ts` `companionScopes` unites the scopes of a squash's tasks. For a pushed squash in local mode it counts every task that the squash starts, done or not, and skips a task whose record already had a base in the squash's parent.
- `--base <ref>` selects neither task once `<ref>` holds the squashes, so CI is not affected.
- The fix was tried first, to be sure that these two gaps are the whole cause: commit 8a23b03f on this branch, written before the task was unblocked. The implement stage keeps it unless this review changes the decision.

Knowledge entries consulted:

- plain-ari-verify-local-mode-the: local mode starts no command; this change touches only the selection and the scope union, which need none.
- a-contract-scope-glob-such-as: the change stays inside `services/verify/` and does not touch `services/verify.ts`.
- yes-implement-it-as-a-follow: the person's decision to implement this as a follow-up on the current develop with the contract as it is.

## Options

1. **Leave out a done task that spans two commits of the merged side, and count every task that a pushed squash finishes (chosen).** Costs one more read of the record's history for each done task that a merge brought in unchanged. The hook no longer judges such a task at all.
2. **Keep judging the spanning task, over the files of its two squashes only.** Neither squash says which task changed which path, so the task would need the union of both squashes' scopes. That is a new window shape used by the scope, locked and tests gates, for a task that CI judged already.
3. **Leave out every done task that a merge brought in unchanged.** Simplest, but it also drops the tasks that one squash started and finished, which #207 deliberately judges by that squash, and the locked suites pin that.
4. **Move local mode's fork to the newest pushed commit on the first-parent line.** It changes coverage, signatures and every other reader of the fork, far beyond this bug.

## Decision

Option 1.

**Selection (`local.ts`).** `broughtInUnchanged` also accepts a done record, under the conditions that already hold for an unfinished one: not the worktree's active task; record and contract at `HEAD` byte-for-byte those of a pushed boundary commit other than the branch's own pushed commit; and the branch's own pushed commit holds them as `HEAD` or as the fork does. A done record must meet one more condition, `finishedLater`: in the history of that boundary commit, the commit that first gave this incarnation of the record a base differs from the one that first held it done. A task that one squash started and finished therefore stays judged as today. So does a task that the branch pushed or changed itself.

**Scope union (`scope.ts`).** For a pushed squash in local mode, `companionScopes` also counts a task that the squash finishes although it started earlier: done at the squash, and not done in its parent. A task that was done before the squash still does not count. `Companions` gets a `started` count, so the attested text can say `starts 1 task and finishes 2`; the existing texts stay as they are.

It beats option 2 because the spanning task was judged by CI before each squash merged, and option 3 because it keeps #207's judgement.

## Acceptance criteria

- AC-1: in a pushed branch that merged `origin/main` after S1 (starts the source task and leaves it blocked), a pushed commit outside every task and S2 (finishes the source task, starts and finishes a docs task), plain `ari verify` exits 0. The source task is not failed for `build/**`, and the docs task is not failed for the source task's paths. The code before this task fails both with `outside the scope: <path>`.
- AC-2: `ari verify --base` and `--all` judge those tasks as before, and the locked suites pass unchanged.

`verify-squash-merged-finish.test.ts` pins both at the CLI boundary, with these edges: a path of S2 that no task it finishes holds still fails; the finished task is judged again once the branch changes its record; and a task that the branch itself started in a pushed commit and finished in an unpushed one is still judged.

## Scope

- `packages/ariadne/src/services/verify/local.ts`: `broughtInUnchanged` and the new `finishedLater`.
- `packages/ariadne/src/services/verify/scope.ts`: `companionScopes`, the `started` count and `squashTasks`.
- `packages/ariadne/tests/cli/verify-squash-merged-finish.test.ts`: the new tests.
- `packages/ariadne/docs/design.md`, `packages/ariadne/docs/reference.md`, `packages/ariadne/AGENTS.md`: which finished tasks a merge leaves out, and whose scopes a pushed squash unites.

Left alone: `services/verify.ts`, `locks.ts` (it reads the same companions), coverage, the selection of `--base` and `--all`, and every locked test file.

## Risks and open questions

- The hook no longer reports a problem of a spanning task that the merged side holds. That work is not the branch's, CI judged each squash before it merged, and `ari verify --all` still judges it.
- A task that a pushed squash finishes lends its scope to the squash's other tasks, wherever it started. That is the trust that tasks started in the squash already get, and it holds only for pushed squashes in local mode, so it cannot widen a scope in CI.
- `finishedLater` reads the record's history once for each done task that a merge brought in unchanged. On the real sisyphus branch, which merged develop, the hook then passes with 35 tasks in the report.
- The installed `ari` runs the hook, so the fix helps a clone only after the next ariadne release is installed there.
