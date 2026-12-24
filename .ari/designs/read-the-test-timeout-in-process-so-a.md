# Read the test timeout in-process so a sandbox cannot hide it

## Problem

`test-setup.ts` sets its 30 s default only when the run's command line has no explicit `--timeout`. On macOS it reads that command line from `/bin/ps`. `/bin/ps` is setuid root, and macOS refuses to start a setuid program inside any sandbox, even with a profile of `(version 1)(allow default)`. A sandboxed run therefore ignores an explicit `--timeout` again: with `--parallel=2 --timeout 1000`, two 3 s tests pass instead of stopping after 1000 ms, and each file prints the fallback warning.

This affects coding agents that sandbox their commands on a Mac; ari's own Codex preset runs `codex exec --sandbox workspace-write`. A check with `--timeout 120000` would still stop its slow tests after 30 s there, which is the failure that the first change removed for other runs.

The fallback has no test either. Its warning, or the 30 s it promises, could disappear and all six cases of `test-timeout.test.ts` would still pass, because each of them takes the path where the lookup succeeds.

## Context

- The design of the first change, `honour-an-explicit-bun-test-timeout-over-the`, explains why the preload has to read the operating system's command line: a preload sees `--timeout` in neither `process.argv` nor `process.execArgv`, and `bun:test` cannot read the current limit. That still holds. This design replaces only its macOS source, `ps`.
- CI pins Bun 1.4.5; the machine that runs this contract has 1.5.0. Probes with a two-file fixture on macOS:
  - `_NSGetArgc` and `_NSGetArgv` of libSystem, called through `bun:ffi`, return the arguments that `ps` prints: `--test-worker --isolate --timeout=1000 ...` in a worker, and the typed command line in a run without workers.
  - Under `(allow default)`, and under a default-deny profile that allows only process starts, file reads, writes to temporary directories, `sysctl-read` and `mach-lookup`, `/bin/ps` fails with EPERM while the `bun:ffi` lookup returns the flag in every worker.
  - The lookup took 0.3 ms per file on 1.5.0, and at most 7 ms on 1.4.5. The first design measured 4 to 19 ms for `ps`.
  - `dlopen` looks up a bare library name in the current directory first, so the preload has to give the absolute path.
  - `bun test --define 'process.platform="linux"'` replaces `process.platform` in the preload too, in every worker, on both versions.
- Linux reads `/proc/self/cmdline`, which needs no other program, so a sandbox does not get in its way unless `/proc` itself is missing.
- `sandbox-exec` cannot start a sandbox inside another one.
- Knowledge consulted:
  - no-source-or-test-file-may: the 1000-line limit; `test-timeout.test.ts` has 67 lines, so the new cases fit there.

## Options

- **A. Keep `ps` and document the exception** in both guides. No code risk, but an explicit `--timeout` would still be ignored in the sandboxes that agents use, and only a person can change the frozen contract commands that rely on it.
- **B. Read the arguments in-process through `bun:ffi` (chosen).** `_NSGetArgc` and `_NSGetArgv` are the documented way to reach a process's own arguments on macOS. No subprocess, so no sandbox rule about starting programs applies. It costs about 15 lines and a dependency on `bun:ffi`, which Bun calls experimental.
- **C. `sysctl` with `KERN_PROCARGS2` through `bun:ffi`.** It returns the same data, but in a packed buffer that has to be parsed, and a sandbox profile can deny `sysctl-read`.
- **D. B, with `ps` as a second source.** It would help only if `bun:ffi` failed outside a sandbox. That has not been seen, and it would leave a second path that no test reaches.

For the failed lookup:

- **E. Let it throw.** Bun then fails every file with the reason and exits with 1. The shortest code, but a run without any `--timeout` would stop working in a container without `/proc`, where it works today.
- **F. Keep 30 s and print a warning (chosen)**, as the first change promised, and pin it with a test.

## Decision

Options B and F. On macOS the preload opens `/usr/lib/libSystem.B.dylib` and reads the argument count and the argument strings; on every other platform it reads `/proc/self/cmdline`. `process.platform` selects the source, so each platform has one source and an error names it. The rest stays: the same pattern looks for `--timeout`, and 5000 still counts as no flag.

One `try` surrounds both sources. When either fails, the preload keeps 30 s and prints which run property it could not read, what it does instead and the error, which names the library or the file. Bun evaluates the preload once per file under `--parallel`, so the warning appears once per file there and once in a run without workers. That is acceptable for a case that no supported platform reaches, and the guide says it.

The tests reach both paths from outside:

- The sandbox cases run the existing fixture through `/usr/bin/sandbox-exec -p '(version 1)(allow default)'` and expect 1000 ms for both files, with `--parallel=2` and in one process. A probe that starts `/usr/bin/true` in the same sandbox decides whether they run, so they are skipped on Linux and inside another sandbox. In that second case the ordinary cases of the file already run sandboxed and cover the same behaviour.
- The fallback case passes `--define` with the other platform's name, so a Mac looks for `/proc/self/cmdline` and Linux for libSystem. Neither exists there, so the lookup fails on both platforms with a real error. The case runs with `--parallel=2 --timeout 1000` and expects both 6 s tests to pass and the warning to name the source and 30000 ms.

## Acceptance criteria

- AC-1: inside `sandbox-exec` with `(version 1)(allow default)`, `--timeout 1000` stops the slow test of both files after 1000 ms, under `--parallel=2` and in one process. On the previous preload at least the first file keeps 30 s in both modes, so both cases fail.
- AC-2: with an unreadable command line and `--parallel=2 --timeout 1000`, both 6 s tests pass under the 30 s default, and stderr says that the explicit `--timeout` gives way to 30000 ms and names the source. Without the warning the text is missing; without the 30 s the tests stop after 1000 ms.
- AC-3: the six existing cases pass without an edit.
- AC-4: the tools guide names `/proc/self/cmdline` and `_NSGetArgv`, says that a sandbox does not hide the flag and that a failed lookup keeps 30 s with a warning, and no longer names `/bin/ps`. The root guide keeps its sentence. `repository-guide.test.ts` pins both.
- AC-5: `test-guard.test.ts`, which is locked, and `workflows.test.ts` pass unchanged.

## Scope

- `test-setup.ts`: the source of the command line on macOS and the handling of a failed lookup. The timeout rule and the environment, git and directory guards stay as they are.
- `tools/scripts/test-timeout.test.ts`: two sandbox cases and one fallback case.
- `tools/AGENTS.md` and `tools/scripts/repository-guide.test.ts`: the new source and the fallback.
- `AGENTS.md`: no edit planned. Its sentence that an explicit `--timeout` wins now holds in a sandbox too, and the tools guide keeps the 5000 ms exception. It is in the contract's scope only in case the review asks for a change.
- Left alone: the first change's contract and design, which record what it did, and every existing command.

## Risks and open questions

- `bun:ffi` is experimental. If a Bun release breaks it, the lookup throws, the run keeps 30 s with a warning, and the explicit-timeout cases fail on macOS CI, which runs them on every Bun bump.
- Reading through a wrong pointer would crash the process instead of throwing. The two functions have a fixed signature, the preload refuses a null result, and it reads only `argc` strings.
- Codex itself is not installed on this machine, so its own profile has not been tried. The default-deny profile of the probe stands in for it.
- The Linux half of the fallback case, a missing libSystem, runs only in CI, because this machine has no container runtime.
- None open.
