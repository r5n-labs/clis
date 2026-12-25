# Adopt the Biome, TypeScript and Bun types bump

## Problem
Dependabot's PR #206 bumps @biomejs/biome 2.6.10 to 2.6.11, @types/bun 1.4.5 to 1.5.0, typescript 7.0.2 to 7.1.2, @types/react, gettext-parser, lefthook and web-tree-sitter. Its Lint, Type Check and Build jobs fail, so the bump cannot merge.

- Biome 2.6.11 prints a union type that fits in 120 columns on one line, where 2.6.10 kept one `|` member per line, so `bun biome check` flags six source files.
- @types/bun 1.5.0 types `SyncSubprocess.exitCode` as `number | null`: `null` when a signal ended the process (`signalCode` then names it). Five places assign it to a `number`: `tools/builder/startup-probe.ts`, `packages/ariadne/tests/memory/helpers.ts`, `packages/ariadne/tests/services/active-pointer.test.ts`, `packages/ariadne/tests/cli/run-worktree-submodules.test.ts` and `packages/core/tests/helpers/demo.ts` (three sites). The probe error stops every CLI build, because the builder type-checks before it bundles.

## Context
- `tools/builder/startup-probe.ts` runs `<cli> --version` several times and prints a JSON `ProbeReport`: samples, or `failure: { exitCode, stderr }` for a failing run. `tools/builder/index.ts` validates it with a banditypes schema and throws `Startup check failed: bun <main> --version exited with <code>\n<stderr>`; `tools/builder/index.test.ts` pins that message for an exit code. Until now a signal-ended run reached the builder as `exitCode: null` and failed schema validation as an unreadable report, or printed `exited with null`.
- The builder's own `sampleStartup` interpolates `probe.exitCode` of the probe process into its error; a template accepts `null`, so it still type-checks.
- `AriResult` (`packages/ariadne/tests/helpers/cli.ts`) and `DemoResult` (`packages/core/tests/helpers/demo.ts`) type `exitCode: number`. Widening them to `number | null` breaks about thirty callers that pass the code on or compare it as a number, so the change belongs in the helpers that read a `spawnSync` result.
- Hydra and ariadne source already read the async `Subprocess.exitCode`, which was `number | null` before this bump, and need no change.
- `@r5n/cli-core/testing` (`packages/core/testing/process.ts`) is the shared test-support module. Its `runProcessSync` already read `exitCode ?? -1` before this bump, so it type-checks with @types/bun 1.5.0 and is not one of the helpers the bump breaks. It passes `timeoutMs` to `Bun.spawnSync`, whose timeout ends the child with a signal, so its callers in argus, sisyphus and atlas tests may meet `-1` for a timeout; changing it to throw changes their behaviour and lies outside this task's scope.
- bun-does-not-order-the-exit: signals reach children in this repository's tests, so a signal-ended child is a real case, not a theoretical one.
- no-source-or-test-file-may: every file stays under 1000 lines.

## Options
1. Coerce `null` to a number (`exitCode ?? 1`) at each site. Short, but it hides a signal as an ordinary failure and loses the signal's name, which weakens the error a person reads.
2. Widen `AriResult`, `DemoResult` and the probe failure to `number | null`. Honest about the type, but it touches about thirty test files outside a focused bump and pushes the null check into every caller.
3. Keep `number` in the helpers' results and make a signal an explicit outcome: the probe reports a signal-ended run with its signal and the builder says `was ended by <signal>`; the test helpers throw an error that names the signal, since none of their callers expects a signal. Small and faithful: a code stays a code, a signal is named.

## Decision
Option 3.
- `startup-probe.ts` exports `describeExit(result: { exitCode: number | null; signalCode?: NodeJS.Signals | number }): string`, the shape of a `Bun.spawnSync` result. It returns `exited with <code>` when `exitCode` is a number, otherwise `was ended by <signalCode>`, and `was ended by an unknown signal` when Bun gives no `signalCode`, so it never prints `undefined` or `null`.
- The probe's failure report becomes `failure: { exit: string; stderr: string }`, where `exit` is `describeExit` of the failing `--version` run: the probe describes the run itself, so the report has one shape and the builder converts nothing. `index.ts` validates `object({ exit: string(), stderr: string() })` and throws `Startup check failed: bun <main> --version <exit>\n<stderr>`, so the message for an exit code reads exactly as before (`--version exited with 3`). The builder's own error for a failing probe process calls `describeExit(probe)` on its `spawnSync` result.
- A builder regression test gives the fixture CLI `process.kill(process.pid, "SIGKILL")` and expects `--version was ended by SIGKILL`; on the old code the report carries `exitCode: null`, fails validation and the build throws an unreadable-report error instead.
- `packages/ariadne/tests/helpers/cli.ts` exports `exitCodeOf(result)`, which takes the same `spawnSync` shape and returns the code or throws `Error("The child process was ended by <signal>")`; the three ariadne sites use it. `packages/core/tests/helpers/demo.ts` gets the same local helper for its three sites. One shared copy belongs in `@r5n/cli-core/testing`, but `packages/core/testing/**` is outside this task's scope, so the follow-up task `name-the-signal-in-runprocesssync-and-share-exitcodeof` moves both copies there, makes `runProcessSync` name the signal instead of returning `-1`, and tests the helper with a signal-ended child.
- AC-2 covers the helpers whose `spawnSync` exit code the bump stops type-checking, the four files in this task's scope. They gain no dedicated test here: their throw is reached only when a signal ends a test's child, a test of it needs a new test file outside the scope, and the follow-up task adds it next to the shared helper. Their callers' tests (the `helpers` check) show that a normal exit still returns its code.
- `bun lint` reformats the six Biome files; nothing else changes in them.
- `bun install` refreshes `bun.lock`, whose workspace versions fell behind develop's releases during the merge.

## Acceptance criteria
- AC-1: Every workspace type-checks with TypeScript 7.1.2 and @types/bun 1.5.0; the probe reports a signal-ended `--version` run as `was ended by <signal>`, the builder fails with that message and a regression test pins it; an exit code still reads `exited with <code>`.
- AC-2: The ariadne and cli-core test helpers in this task's scope that read a `spawnSync` exit code keep returning a number, throw an error naming the signal otherwise, and their tests pass; `runProcessSync` in `@r5n/cli-core/testing` is left to the follow-up task.
- AC-3: Biome 2.6.11 accepts the repository; the reformatted files change only in formatting and no rule is relaxed.
- AC-4: `bun.lock` matches the catalog, every CLI builds within its unchanged budgets, and no `build.ts` changes.

## Scope
`bun.lock`, `package.json` (only if the install needs it), `tools/builder/**`, the four ariadne test files and `packages/core/tests/helpers/demo.ts` named above, and the six files Biome reformats: `packages/ariadne/src/commands/memory/memory-modes.ts`, `packages/ariadne/src/domain/scope-overlap.ts`, `packages/ariadne/src/services/decisions/backing.ts`, `packages/ariadne/src/services/run-queue/recovery.ts`, `packages/hydra/src/providers/runner-process.ts` and `packages/sisyphus/src/services/repository-state.ts`. The packages' `build.ts` files, their budgets, Biome configuration and the workflows stay as they are.

## Risks and open questions
- `SIGKILL` in the regression test ends the fixture at once on macOS and Linux; Bun reports `signalCode` as the signal's name there.
- Until the follow-up task lands, `runProcessSync` still reports a signal as `-1` and `exitCodeOf` exists twice.
- The gettext-parser patch in `package.json` names 10.0.0 and already did not apply to 10.0.1; this task leaves it as it is.
