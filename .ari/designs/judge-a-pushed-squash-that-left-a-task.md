# Judge a pushed squash that left a task unfinished

## Problem

Plain `ari verify`, the pre-push hook, refuses to push a branch that merged develop after #213 landed there as squash commit 93625fdf. That squash started five tasks and finished four; the fifth, build-release-unit-binaries-in-the-release-workflow, was still blocked when the pull request merged. The branch's own commits are fine, yet the hook fails five tasks, so the person cannot push without `--no-verify`, which the repository's rules forbid.

Two gaps in local mode cause it, both reproduced at the CLI boundary on a small fixture (a pushed `deps` branch, a squash on `main` that finished a docs task and left a source task blocked with its change to `src/app.txt`, and `deps` merging `origin/main` in a second worktree):

1. `services/verify/scope.ts` `companionScopes` counts only the tasks that are done at the squash. The blocked task's files fall outside the union of the done tasks' scopes, so each done task of the squash fails its scope gate with "recorded passed, now failed" (`outside the scope: src/app.txt` in the fixture; release.yml, ci.yml, tools scripts and guides in the real push).
2. The blocked task itself is selected. Local mode's fork is the merge base of the two pushed boundary commits (the `deps` tip and the squash), so `changedTaskIds` counts every record that the merge brought in as changed. The task's recorded base is not an ancestor of the squash that started it, so its window runs from the squash's parent to the working tree and blames it for its squash companions' work and for the branch's own work (`outside the scope: deps/versions.txt`, `outside the scope: docs/done.md`).

## Context

- `services/verify/local.ts` builds the pre-push window: the unpushed commits, `policy` (the newest pushed boundary commits under them), and the fork (the newest one, or the merge base of several). `localIds` selects the active task, the tasks whose working-tree record is done with an uncommitted change, and `changedTaskIds` of `fork..HEAD`. `isPushedSquash` (#207) judges a done task whose start and finish are one commit that a pushed boundary commit holds by that commit alone.
- `services/verify/scope.ts` `companionScopes` reads the records that the squash commit changes, skips the task being judged, a record not done at the squash and a task whose record already held a base in the squash's parent (one the squash did not start), and returns the scopes and artifacts of the rest. `scopeOutcome` adds them to the task's scope and attests `<squash> starts and finishes <n> tasks; its paths are checked against the union of their scopes`; `locks.ts` uses the same companions so that a locked path that a companion's scope holds does not count, and attests `<squash> starts and finishes <n> tasks; locked paths that a companion's scope holds are not counted`.
- `--base` selects with `changedTaskIds` over `fork..HEAD` where the fork is the merge base with `<ref>`: once `<ref>` holds the squash, a blocked task that the branch did not touch is not selected. Coverage (`coverage.ts`) still re-selects an unfinished task that covers an unpushed change no selected task covers.
- `docs/design.md` and `docs/reference.md` describe the squash rule and the local selection; `verify-recompute.test.ts` pins that reference.md contains `starts and finishes`.

Knowledge entries consulted:

- plain-ari-verify-local-mode-the: local mode starts no command; this change only touches selection and the scope union, which need none.
- a-contract-scope-glob-such-as: the change stays in `services/verify/` and does not touch `services/verify.ts`.
- ari-s-agent-hooks-refuse-an: the negative test changes a fixture record through the test helper `rewriteRecord`, not through an agent edit.

## Options

1. **Count every task the squash starts as a companion, and leave out an unfinished task that a merge brought in unchanged (chosen).** `companionScopes` keeps a record whose status at the squash is active, blocked or done, and counts the finished ones apart for the attested text. `localIds` drops, from the tasks that `changedTaskIds` selects, an unfinished task only when all of these hold: it is not the worktree's active task; a policy commit other than the branch's own pushed commit (the first parent of the oldest unpushed commit on `HEAD`'s first-parent line) holds its record and contract byte-for-byte as `HEAD` does, so the merge brought them in; the branch's own pushed commit holds them as `HEAD` does or as the fork does (both may hold neither), so the branch did not change them since the fork; and no policy commit holds the task done. Cost: two small functions and one more attested wording; one `rev-list --first-parent` per run and `git show` of two files at each policy commit, the own commit and the fork for each unfinished candidate.
2. **Judge the unfinished task's window against the squash's union too.** It keeps selecting the task but adds companion scopes to its scope. It still blames it for the branch's own work (`deps/versions.txt`), because its window runs to the working tree, so it fixes only half of the second gap, and it widens an unfinished task's scope in every mode.
3. **Move local mode's fork to the newest pushed commit on the first-parent line.** It would stop the merge from counting the squash's records as changed, but it changes coverage, signatures and every other module that reads the fork, far beyond this bug, and #207's local rules were built on the merge-base fork.
4. **Skip every task whose record a pushed commit holds, done ones included.** It would also drop the done squash tasks, which #207 deliberately judges over their own squash commit; the task asks to keep that judgement.

## Decision

Option 1. It mirrors what `--base` already does once `<ref>` holds the squash, it leaves the done squash tasks to #207's rule, and each change is local to the module that owns it. The extra conditions keep the rule to records that came from the merged side unchanged, as a three-way merge sees them: a task that the branch itself pushed or changed since the fork (its own pushed version differs from both `HEAD`'s and the fork's) stays selected, as `--base <upstream>` would select it; a task that the base branch moved on after the fork while the branch left it alone is left out, as `--base <ref>` leaves it out once `<ref>` holds that version; and a task that a policy commit holds done stays selected, so a merge that keeps the branch's active record over the squash that finished it (`-s ours`, or a conflict resolved to that side) still reaches `lostDoneTasks` and fails as reopened.

The attested text keeps its current form when every companion finished (`starts and finishes <n> tasks`) and says `starts <n> tasks and finishes <m>` when some did not, so the existing outputs and tests stay as they are.

## Acceptance criteria

- AC-1: plain `ari verify` in the second worktree exits 0 and the finished docs task passes its scope and locked gates, with the attested texts `<squash> starts 2 tasks and finishes 1; its paths are checked against the union of their scopes` and `<squash> starts 2 tasks and finishes 1; locked paths that a companion's scope holds are not counted`.
- AC-2: the blocked task that the merge brought in unchanged is not in the report; `--base` and `--all` select as before. More tests pin the edges of the rule: a task that the base branch moved on after the fork (a note on a blocked task older than the fork) is left out too; the branch's own pushed unfinished task stays selected and fails on its own stray path; a task that one boundary commit holds done while the merge kept the other side's active record stays selected and is reported as reopened.
- AC-3: a stray path of the finished task outside every scope of the squash fails it with exactly that path; an unfinished task whose record the branch changed is judged and fails on its own stray path; the worktree's active task is judged and fails on its own stray path.
- AC-4: a squash whose companions are all done keeps the old text, a companion that the squash did not start still does not count, #207's judgement stays, and the locked verify suites pass unchanged.
- AC-5: design.md, reference.md and AGENTS.md describe the companions (done or not), the new attested text and the left-out unfinished task brought in unchanged; a documentation test asserts it.

## Scope

- `packages/ariadne/src/services/verify/scope.ts`: `companionScopes` counts every task the squash starts and how many of them it finishes; a shared `squashTasks` phrase for the attested texts.
- `packages/ariadne/src/services/verify/locks.ts`: `companionNote` uses that phrase.
- `packages/ariadne/src/services/verify/local.ts`: `broughtInUnchanged`, applied to the `changedTaskIds` part of `localIds`.
- `packages/ariadne/tests/cli/verify-squash-unfinished.test.ts`: the repro, the three negative cases of AC-3, the three selection cases of AC-2 (a task older than the fork that the base branch moved on, the branch's own pushed unfinished task, and a task done on one boundary commit and active on the other) and the documentation test.
- `packages/ariadne/docs/design.md`, `packages/ariadne/docs/reference.md`, `packages/ariadne/AGENTS.md`: the documented behaviour, including the conditions of the leave-out rule and the one finding it gives up (a task that the merged side finished and reopened after the fork). The tests of AC-2 and AC-3 are written in the implement stage.

Left alone: `services/verify.ts`, coverage, `--base` and `--all` selection, the window of an unfinished task, and every existing test file (locked).

## Risks and open questions

- An unfinished task that a merge brought in unchanged is no longer judged by the hook even when unpushed commits change files in its scope. Coverage still selects it when `requireTask` is true and no selected task covers the change, and CI's `--base <ref>` judges the range once `<ref>` is the side it came from; with `requireTask` false such a change belongs to no task in any mode. The rule never drops a task that the branch pushed or changed since the fork, or one that a boundary commit holds done, so the branch's own tasks and a reopened task whose done version is a boundary commit keep every finding they have today. One finding is lost: a task that the merged side finished after the fork and reopened in a later pushed commit, which the branch never touched, is left out, so the hook no longer reports it as reopened. `--base <ref>` does not report it either once `<ref>` holds both commits; it is the merged side's own pull request that its CI judges.
- "The branch's own pushed commit" is read from `HEAD`'s first-parent line, git's convention for `git merge` on the branch. A merge made the other way round (the merged side as first parent) treats the other side as the branch's own, so the task stays selected and the hook fails as it does today; the rule only ever narrows what it leaves out.
- A blocked companion widens the scope union of the done tasks of its squash. That is the same trust that done companions already get: the squash cannot say which task changed which path, and the companions' contracts come from that commit.
- When such an unfinished task is judged (its record changed, or it is the active task), its window still starts at the squash's parent and may list its companions' paths as well as its own; this change does not alter that window, and the negative tests assert only that its own stray path is listed.
