# Honour an explicit bun test --timeout over the preload default

## Problem

`test-setup.ts` calls `setDefaultTimeout(30_000)`. In Bun that call outranks `--timeout`, so the preload replaces the limit that the command line asked for:

- under `bun test --parallel` Bun runs the preload in every worker and again for every file, so every test gets 30 s whatever `--timeout` says;
- in one process, without `--parallel`, Bun runs the preload once and drops its limit after the first file, so the tests of the first file get 30 s and the later files keep `--timeout`, or Bun's own 5 s when there is no flag.

Contracts that ask for `--timeout 60000`, `120000` or `180000` therefore stop their slow `ari run` and `ari verify` tests after 30 s. Those tests take about 22 s alone and time out whenever the machine is loaded, which blocks two other branches. The root guide also describes the behaviour wrongly: it says that Bun applies the preload's timeout to the first file only, which holds only without `--parallel`.

## Context

- The commands of a started contract are frozen and only a person can change them, so the commands as they are written today have to start working. They use `--timeout <ms>`, some with `--parallel` and many without it over several files.
- CI pins Bun 1.4.5; the machine that runs these contracts has Bun 1.5.0. Probes with a three-file fixture gave the same answers on both, except where noted:
  - in a preload, `process.argv` is the runtime and the test file, `process.execArgv` is empty, and the environment holds only worker ids; `bun:test` exports `setDefaultTimeout` but nothing that reads the current limit;
  - `[test] timeout` in `bunfig.toml` has no effect, with or without `--parallel`;
  - the operating system's command line of a worker is `bun test --test-worker --isolate --timeout=<ms> ...`. Bun always passes `--timeout` there, with its own default of 5000 when the person gave none;
  - a run without workers, which includes `--parallel` over a single file and `--isolate`, keeps the typed command line, with `--timeout <ms>` or `--timeout=<ms>` as written;
  - in one process nothing in the preload reaches the later files: calling `setDefaultTimeout` from its `beforeAll`, `beforeEach`, `afterEach` or `afterAll` hook still left them on the command line's limit;
  - when the preload leaves the limit alone, `--timeout` limits every file in every mode.
- A nested `bun test` inherits `BUN_TEST_WORKER_ID` from the worker whose test started it, so that variable does not prove that a process is a worker.
- `ps` answered in 4 to 19 ms on this machine at a load of about 70. Linux offers `/proc/self/cmdline` without a subprocess. CI runs the tests on macOS and Linux only.
- Knowledge consulted:
  - run-the-whole-ariadne-suite-with: the documented command for the whole ariadne suite is `bun test --parallel --timeout 30000`, so an explicit 30 s has to keep meaning 30 s.
  - the-test-preload-sets-protocol-file: the preload also carries the git guard, which this change must leave alone.
  - no-source-or-test-file-may: the 1000-line limit; `workflows.test.ts` is long already, so the new tests get their own file.

## Options

- **A. Skip `setDefaultTimeout` in workers**, recognised by `BUN_TEST_WORKER_ID`. One line, no process lookup. It loses the 30 s default for `bun test --parallel` without `--timeout`, which falls to Bun's 5 s; it still overrides the flag in the first file of a run without `--parallel`, which the blocked contracts use; and a nested run mistakes itself for a worker.
- **B. A documented environment variable**, such as `R5N_TEST_TIMEOUT_MS`. Honest and simple, but `--timeout` would go on being ignored, and every contract and guide would have to change its commands, which only a person can do for the frozen ones.
- **C. A larger default**, such as 120 s. One number, but `--timeout` would still be ignored in both directions: a contract that asks for 180 s would get 120 s, and a hung test would hold CI four times as long as `--timeout 30000` allows.
- **D. Read the flag from the process's own command line (chosen).** The preload reads `/proc/self/cmdline` where it exists and otherwise asks `/bin/ps -ww -o command= -p <own pid>`; `-ww` keeps `ps` from cutting a long command line, whose `--timeout` usually comes last, to the terminal's width. If the command line has a `--timeout` other than 5000, the preload does nothing and Bun applies the flag itself; otherwise it sets 30 s as today. It costs one short `ps` per test file on macOS and nothing measurable on Linux.
- **E. D, but a worker reads its parent's command line**, which shows whether the person typed `--timeout 5000`. It settles that single value at the price of a second lookup and of relying on the internal `--test-worker` flag to recognise a worker.

## Decision

Option D. It is the only option in which the commands that people and contracts already use mean what they say, in both modes, while a run without the flag keeps the limits it has today: 30 s for every file under `--parallel` and for the first or only file in one process, and Bun's 5 s for later files in one process, which the preload cannot reach. That is why the guides go on asking for `--timeout 30000` on a multi-file run without `--parallel`. The preload never passes the parsed number on: it only decides whether to step back, so Bun stays the one place that applies `--timeout`.

`--timeout 5000` counts as no flag, because a worker cannot tell it from Bun's own default. The files that the preload reaches, which are every file under `--parallel` and the first one in one process, then keep 30 s, and the later files of one process get the 5 s. The error is on the lenient side and no command in the repository asks for 5 s, so E's extra lookup is not worth it; the tools guide documents the exception with this first-file limit.

If the command line cannot be read, for example in a sandbox that forbids `ps`, the preload keeps 30 s, which is today's behaviour, and prints one warning with the operation and the reason, so an ignored `--timeout` is never silent again.

## Acceptance criteria

- AC-1: under `--parallel=2`, `--timeout 1000` and `--timeout=1000` stop the slow test of both fixture files after 1000 ms. The fixture's tests last 6 s, so on the previous preload they pass under its 30 s and the test fails.
- AC-2: without `--parallel`, `--timeout 1000` stops the slow test of both files, the first one included.
- AC-3: without `--timeout`, the 6 s tests of both files pass in two parallel workers, and in one process the first file's test passes, which Bun's own 5 s default would not allow. The same one-process run stops the second file's test after 5000 ms: this pins the first-file limit that the guides state and Bun's own default, which the preload compares with. Under `--parallel=2`, `--timeout 5000` keeps 30 s, so both tests pass, and the tools guide documents that exception.
- AC-4: the root guide's Testing section says that an explicit `--timeout` wins and limits the first-file remark to runs without `--parallel`, within 150 lines; the tools guide explains the lookup and names the test to run when Bun moves. `repository-guide.test.ts` pins both.
- AC-5: `test-guard.test.ts`, which is locked, and `workflows.test.ts`, which starts a real run with the preload and synthetic OIDC variables, pass unchanged.

## Scope

- `test-setup.ts`: the lookup and the condition around `setDefaultTimeout`; the environment, git and directory guards stay as they are.
- `tools/scripts/test-timeout.test.ts` (new): real `bun test` runs over a two-file fixture. It compares the limit that Bun prints, not elapsed time.
- `tools/scripts/repository-guide.test.ts`, `AGENTS.md`, `tools/AGENTS.md`: the corrected description.
- Left alone: every `--timeout 30000` in `package.json`, the workflows and the package guides, which stays correct, and all existing contracts.

## Risks and open questions

- Bun could rename the flag, stop passing it to workers or change its 5 s default. In the first two cases the preload falls back to 30 s and the explicit-timeout cases fail. In the last, a parallel run without `--timeout` would get Bun's new default, and the one-process case fails, because it expects the second file to stop after exactly 5000 ms. CI runs the test on every Bun bump.
- Leaving out `-ww` would not fail the test: with its output piped, macOS `ps` prints the whole line even with `COLUMNS=20`. The flag guards against a `ps` that does cut it.
- A `--timeout <digits>` inside another argument, such as a `-t` pattern, would be read as the flag in a run without workers, which would then keep Bun's own limit. No command in the repository does that.
- Contracts that ask for more than 30 s now really wait that long for a hung test. That is what they ask for, and each check's own `timeout` still bounds the command.
- The Linux branch runs only in CI, because this machine has no container runtime running; the Linux test job and Ariadne Verify run the same test there.
- None open.
