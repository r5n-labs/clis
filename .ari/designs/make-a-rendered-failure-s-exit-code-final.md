# Make a rendered failure's exit code final

## Problem

A TLA+ model of `cli.main`'s single exit point (`define-cli.ts`, `process-lifecycle.ts`, `route.ts`, `failure.ts`) found a trace in which the process exit code contradicts the error document on stdout.

1. A command schedules a timer that throws later, then throws `Cancel`.
2. `runCommand` catches it, and `renderFailure` writes `{"error":{"_tag":"Cancel","exitCode":0}}` in `--json` mode.
3. The outcome code is 0 and `exitNow` is false, so `main` returns without calling `lifecycle.exit`. The process is left to end naturally.
4. The timer throws. `fail` in `process-lifecycle.ts` sees no exit in progress (`state.ending` is unset), writes no second document because one is written already, and calls `exit(1)`.

The process exits 1 while the only document says `exitCode` 0. The repro is `quit --json` with a command that does `setTimeout(() => { throw new Error("late failure") }, 20); throw new Cancel();`.

An `Exit` with code 0 takes the same path. A failure with a non-zero code does not: `main` calls `lifecycle.exit(code)`, which sets `state.ending`, and every later `fail` returns early.

## Context

- `define-cli.ts` `main`: `if (outcome.code === SUCCESS_EXIT_CODE && !outcome.exitNow) return;` otherwise `await lifecycle.exit(outcome.code)`. `exitNow` exists for results that must end the process even with code 0: the interactive menu and help whose `suggest` hook was still running.
- `process-lifecycle.ts` `exit` stores the drain in `state.ending`; `fail` returns early once it is set, so the first code to reach `exit` stands.
- `route.ts` builds every `Outcome`: `execute` catches whatever `route` throws and `runCommand` catches whatever the command throws. Both call `renderFailure` and today return `exitNow: false`.
- `cli.run` returns `outcome.code` only and ignores `exitNow`, so it is unaffected.
- The README ("Errors and exit codes") says that after a failure outside the command's promise "the first failure's exit code stands", and that a failure after the result was written leaves the result as the only document. Both stay true. `detached --emit --json` pins the second: exit 7 with the result document.
- Knowledge consulted:
  - the-design-gate-checks-structure-only: the review agent and the tests carry the weight, not the gate.
  - no-source-or-test-file-may: the new test and fixture go in files of their own.

## Options

1. **Let `fail` keep the code of a rendered failure.** `process-lifecycle` would learn that a command already failed and have `fail` exit with that code. It adds state to a second module and leaves the Cancel process running until its timers end, so a late throw can still change what is written to stderr.
2. **Make `Cancel` and `Exit` with code 0 special in `main`.** It fixes the trace but lists error types in the exit point, and misses any other failure whose code is 0.
3. **Report `exitNow` for every failure the router renders (chosen).** `runCommand` returns an `Outcome` and both catch blocks produce `{ code, exitNow: true }` through one helper. `main` then calls `lifecycle.exit(code)` for any rendered failure, as it already does for non-zero codes, so `state.ending` is set before the event loop can run a late failure.

## Decision

Option 3.

- `route.ts` gets `failed(error, json): Outcome` that calls `renderFailure` and returns `exitNow: true`. `execute`'s catch and `runCommand`'s catch use it.
- `runCommand` returns `Promise<Outcome>`: a command that finishes returns `{ code, exitNow: false }`, so a command that only wrote its result still lets a late failure set the exit code, as the README says. The missing-`run` help path goes through `written`, which returns the unchanged success outcome.
- `route` returns what `runCommand` returns.
- `main` and `process-lifecycle.ts` are unchanged. For a rendered failure `main` now reaches `lifecycle.exit(code)` with code 0 too: `drainAndExit` sets `process.exitCode`, waits for stdout and stderr to drain or their readers to go away, and calls `process.exit(0)`. A throw from a timer in that window finds `state.ending` set and writes nothing.
- Side effect, intended: a `Cancel` while timers keep the event loop alive now ends the CLI instead of waiting for them, as `Exit` with a non-zero code always did. The README states that a command's failure ends the CLI with `process.exit`, and now says that `Cancel` is such a failure.
- The README line "the first failure's exit code stands" gains the sentence that a command's own failure, `Cancel` included, fixes the exit code. The `main` list adds Cancel to the failure bullet.

Tests, in `tests/exit-after-failure.test.ts` with the fixture `tests/fixtures/failure-then-late-throw.ts` (a separate fixture so the demo CLI's help output does not change). The fixture CLI has one command that schedules a throwing timer and then fails the way an argument says: `Cancel`, `Exit` with code 0, `Exit` with code 5, or a result followed by the late throw.

- Cancel and Exit 0 with `--json`: exit 0, stdout is the single error document, the document's `exitCode` equals the process exit code, stderr has no late failure text.
- The same without `--json`: exit 0, stdout empty.
- Cancel with a `setInterval` that never ends: the process exits 0 (the test spawn would time out on the previous behaviour).
- Exit 5 followed by a late throw: exit 5.
- A result followed by a late throw: exit with the late failure's code and the result as the only document, the same as `detached --emit`.

The Cancel test fails on the previous code: exit 1 with the Cancel document.

## Acceptance criteria

- AC-1: A command that throws Cancel, or an Exit with code 0, and has a timer that throws later ends the CLI with exit code 0 as its failure states: with `--json` stdout carries the one error document with `exitCode` 0, without it stdout is empty, and the late throw writes nothing.
- AC-2: A command that throws Cancel while a timer keeps the event loop alive ends the CLI with exit code 0 once its output has drained, as a failing command with a non-zero code already does, instead of waiting for the timer.
- AC-3: A command that fails with a non-zero code keeps that code when a timer throws later, and a command that has written its result and then fails outside its promise still exits with that failure's code and keeps the result as the only document.
- AC-4: Parsing, help, version, the interactive menu, `cli.run` and every other exit code behave as before, and the README says that a command's failure, Cancel included, fixes the exit code.

## Scope

`packages/core/src/cli/route.ts`, `packages/core/README.md`, the new `tests/exit-after-failure.test.ts` and `tests/fixtures/failure-then-late-throw.ts`, and one path constant in `tests/helpers/demo.ts`. `define-cli.ts`, `process-lifecycle.ts`, `failure.ts` and `util/file-lock.ts` are untouched.

## Risks and open questions

- A command that throws `Cancel` and leaves detached work on timers no longer gets to finish it in the same process. This matches `Exit` with a non-zero code, and the README told commands to finish their work before failing.
- A late failure after a rendered failure is now silent on stderr in text mode, as it already is after a non-zero failure. The first failure is the one the person sees.
- Nothing else is open.
