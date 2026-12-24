# Keep the session start out of files that earlier tasks locked

## Problem

`ari verify --json` on this branch fails four done tasks on their locked gate. Three of them can be fixed without a person:

- `answer-a-user-scope-session-start-step-aside` locked `hooks/policy.ts` and `hooks/types.ts`;
- `resolve-user-homes-in-one-place-lock-receipt` locked `hooks/policy.ts` and `hooks/types.ts`;
- `register-ari-s-session-start-at-user-scope` locked `hooks/types.ts`.

The setup-check task (commit 36d4b9d8) later added `notice?: HookNotice` to `HookOutcome` in `types.ts` and passed it through `policy.ts`'s session start, and the review-fix task (c14845bb) added `HookScope` and threaded the scope through `evaluateHook`. Verify compares a done task's locked files with their state at its start, and "any commit of the branch that changes a locked file after the base, a later task's included, fails the task that locked it" (docs/reference.md). The fourth, `record-how-each-agent-runs-user-level-hooks`, locked all of `packages/ariadne/src/**` and cannot pass while the branch changes any source; only a person can settle it, so it stays out of this task.

## Context

- At 636e4114 (the branch's merge base with develop, and the state all three tasks locked), `policy.ts` `evaluateHook` routes `session-start` to its private `sessionStart`, which calls `session-start.ts` `sessionStartText(workspace, warnings)` and returns a `HookOutcome` without a notice; `types.ts` has no `HookScope` and no `HookNotice`.
- Today `session-start.ts` `sessionStart(workspace, adapter, warnings, scope)` returns `{ text, notice }`; `registry.ts` calls `evaluateHook` for every event, `evaluateHook(input, host, "user")` for the user copy, and renders through `notice.ts` `renderOutcome`, which reads `outcome.notice`.
- No test calls `evaluateHook` with a session-start event; every session-start test goes through `ari hook <agent> session-start`.
- Knowledge consulted:
  - a-commit-outside-a-task-s: the change lands as its own task, so the review diff shows only this move.
  - the-command-drift-test-reads-every: the docs only name modules, no new command text.

## Options

1. **Leave the files changed.** Three tasks keep failing verify, which the branch needs to pass.
2. **Move the session-start outcome into its own module and restore both files** (chosen). `registry.ts` sends every session-start event to the new module; `policy.ts` and `types.ts` go back to the locked bytes. Costs one small module that repeats the dozen lines of `policy.ts`'s session start, and keeps a `sessionStartText` export for `policy.ts`'s own path.
3. **Rewrite history so the earlier tasks never saw the change.** Rebasing a shared branch is out of bounds, and it would not change what the locks say.

## Decision

Option 2.

- New `hooks/session-outcome.ts`:
  - exports `HookScope = "project" | "user"`, `HookNotice = { text, key }` and `SessionOutcome = HookOutcome & { notice?: HookNotice }`;
  - exports `sessionOutcome(input, adapter, scope)`, the session start that `policy.ts` had: it opens the project through `projectFinder().at(input.cwd)`, answers a fault with `faultText(fault, scope)` when `ariInstalledAt`, a repository without `.ari/` with `missingStateText(scope)` when `hooksWithoutState`, else allows, and otherwise calls `session-start.ts` `sessionStart(workspace, adapter, warnings, scope)` and returns the context with the notice and the warnings, exactly as the current `policy.ts` code does.
- `registry.ts`: the project path calls `sessionOutcome(input, adapter, "project")` for a `session-start` event and `evaluateHook` for every other event; `userSessionStart` calls `sessionOutcome(input, host, "user")`. Both render through `renderOutcome`, which now takes a `SessionOutcome`.
- `session-start.ts`, `notice.ts`, `setup-check/` and any other importer take `HookScope` and `HookNotice` from `session-outcome.ts`. `session-start.ts` also exports `sessionStartText(workspace, warnings)` again, the project text without a host (`adapter` null, so the setup check runs with no host agent), because the restored `policy.ts` imports it; that path is reached only by direct callers of `evaluateHook`.
- `policy.ts` and `types.ts`: `git checkout 636e4114 -- <file>`, so both are byte for byte the locked state.
- Docs: the package AGENTS.md names `session-outcome.ts` as the module that answers session-start events; docs/design.md's setup-check paragraph says the same where it names the outcome.

## Acceptance criteria

- AC-1: `policy.ts` and `types.ts` equal their bytes at 636e4114, and the three tasks pass verify's locked gate.
- AC-2: Every session-start behaviour of the branch is unchanged, and the hook, setup-check, user-scope and session-start tests pass without edits.
- AC-3: AGENTS.md and design.md name the new module, and the drift and agents-block tests pass.

## Scope

- New: `src/services/hooks/session-outcome.ts`.
- Changed: `src/services/hooks/registry.ts`, `session-start.ts`, `notice.ts`; `policy.ts` and `types.ts` restored; the package AGENTS.md and docs/design.md.
- Left alone: every test (they must pass unchanged), the setup-check probes apart from a type import if needed, and the fourth task's lock.

## Risks and open questions

- `policy.ts`'s own session-start branch stays, reached only by a direct `evaluateHook` call; it gives the project text without the host's setup problems and without a notice. Nothing in `src` takes that path.
- `record-how-each-agent-runs-user-level-hooks` still fails verify: it locked all of `src`, and only a person can accept a change to that done task's lock. The pull request says so.
