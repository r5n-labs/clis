# Lend an unfinished task's scope only to a pushed squash

## Problem

#229 (task judge-a-pushed-squash-that-left-a-task) made `services/verify/scope.ts` `companionScopes` count every task that a commit starts, done or not, so that the pre-push hook passes a branch that merged a pushed squash which left a task blocked. `companionScopes` runs for any task whose start and finish are one commit, in every mode, so the change also reached `ari verify --base` and `--all`, which #229 said were unchanged. `scopeOutcome` and `locks.ts` `lockedOutcome` both use those companions, so a finished task's out-of-scope paths, and changes to its locked paths, now pass in CI as soon as any task started in the same commit has a scope that covers them. Before #229 that companion had to be done and pass its own gates; now it only has to be started, which makes it cheap to hide out-of-scope work behind a throwaway task with a broad scope.

Reproduced at the CLI boundary: one commit (a squash of a work branch) that finishes a docs task (scope `docs/**`, lock `src/**`), starts a source task left active (scope `src/**` and `docs/**`), changes `src/app.txt` and adds `src/extra.txt`. On #229's head `ari verify --base main`, `ari verify --all` and plain `ari verify` with that commit unpushed all pass the docs task; before #229 each failed its scope gate (`outside the scope: src/app.txt`, `outside the scope: src/extra.txt`) and its locked gate (`changed src/app.txt`, `added src/extra.txt`).

## Context

- `services/verify/local.ts` `isPushedSquash(root, window, commits)` is true only in local mode, for a task whose start and finish are one commit that a pushed boundary commit (`window.policy`) holds. `scope.ts` already imports it for `windowChanges`, and `locks.ts` uses it for `squashPair`. That is the case #229 had to fix: a squash on the base branch, whose pull request CI has already judged, merged into the branch being pushed.
- Under `--base <ref>` that pushed squash is in `<ref>`, so its tasks are not selected at all, and `--all` judged it before #229 against the done companions only. Neither mode needed the wider union.
- `companionScopes` returns `Companions` (`scopes`, `artifacts`, `tasks`, `finished`); `squashTasks` builds the attested text from `tasks` and `finished`. With only done companions counted, `tasks === finished` and the text stays `starts and finishes <n> tasks`, as it was before #229.
- `verify-recompute.test.ts` pins that reference.md contains `starts and finishes`, and the documentation test of `verify-squash-unfinished.test.ts` pins `done or not`, `starts <n> tasks and finishes <m>` and `brought in unchanged` in design.md and reference.md, plus `broughtInUnchanged` in AGENTS.md.

Knowledge entries consulted:

- plain-ari-verify-local-mode-the: local mode starts no command; the change only narrows which records count as companions and starts none.
- a-contract-scope-glob-such-as: the change stays in `services/verify/scope.ts` and does not touch `services/verify.ts`.

## Options

1. **Count an unfinished companion only when `isPushedSquash` holds (chosen).** `companionScopes` asks `isPushedSquash(root, context.window, commits)` once and keeps an active or blocked record only then; otherwise it keeps only a record done at the commit, as before #229. Cost: one call that reads `window.policy` (at most a few `merge-base --is-ancestor` calls, none outside local mode) per judged task. `--base`, `--all` and an unpushed commit return to the pre-#229 verdict; #229's fixture keeps passing.
2. **Drop unfinished companions altogether and fix #229's case another way**, for example by judging a pushed squash's done tasks only over their own scope in local mode. That reopens #229's bug (the blocked task's files would fail the done tasks again) or needs a new rule that skips the scope gate for a pushed squash, which is a weaker check than the union.
3. **Keep unfinished companions everywhere but require them to pass their own scope gate.** It would still let a started, never-reviewed task lend its scope in CI, and it needs a second judgement per companion; more code and still weaker than "done".

## Decision

Option 1. It limits #229's wider union to the one situation it was built for, a squash that a pushed boundary commit holds under the pre-push hook, whose pull request CI already judged, and puts every other mode back to the verdict it had before #229 without new rules. It is a two-line change in `companionScopes` and leaves `local.ts` and `locks.ts` untouched.

## Acceptance criteria

- AC-1: `--base main` and `--all` over one commit that finishes a docs task, starts an active source task with a wider scope and changes `src/app.txt` and adds `src/extra.txt` fail the docs task with exactly the two scope details and the two locked details, exit 1; tests in `verify-squash-unfinished.test.ts`, failing on #229's head.
- AC-2: plain `ari verify` with that commit unpushed fails the docs task the same way; a test in the same file.
- AC-3: only a pushed squash in plain `ari verify` counts an unfinished companion; the existing tests of the file, #229's repro with its `starts 2 tasks and finishes 1` texts included, still pass.
- AC-4: design.md, reference.md and AGENTS.md say that an unfinished companion counts `only for a pushed squash` in plain `ari verify`, and that `--base`, `--all` and an unpushed commit count only the tasks the commit finishes; the documentation test asserts the phrase.
- AC-5: the locked suites pass unchanged, and `local.ts` and `locks.ts` do not change.

## Scope

- `packages/ariadne/src/services/verify/scope.ts`: `companionScopes` asks `isPushedSquash` before it keeps an unfinished record.
- `packages/ariadne/tests/cli/verify-squash-unfinished.test.ts`: a fixture `singleCommitBranch` and three tests (`--base main`, `--all`, plain unpushed), plus the phrase in the documentation test.
- `packages/ariadne/docs/design.md`, `packages/ariadne/docs/reference.md`, `packages/ariadne/AGENTS.md`: the companion rule says when unfinished tasks count.
- Left alone: `local.ts` (`broughtInUnchanged` and `isPushedSquash`), `locks.ts`, the test helpers and every locked suite.

## Risks and open questions

- A squash that a pushed boundary commit holds can still lend an unfinished task's scope under the hook. That is #229's intended trade-off: the hook is early feedback, the squash's own pull request was judged by CI's `--base` before it merged, and CI's `--base` for the branch being pushed does not select those tasks.
- `--all` over a history that holds a squash which left a task blocked fails its done tasks again, as it did before #229. That is the strict verdict CI's `--all` had and the review asked to keep; a person who runs `--all` over such history sees which paths the blocked companion carried.
