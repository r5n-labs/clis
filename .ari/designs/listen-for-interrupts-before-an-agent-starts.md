# Listen for interrupts before an agent starts

## Problem

CI now runs the test files in parallel worker processes (`--parallel`), and two ariadne tests have failed intermittently on loaded runners.

- **The SIGTERM test for `ari run`** (`tests/cli/interrupt.test.ts`).
  - The test waits until the agent has written its pids, sends SIGTERM to ari and expects exit 143.
  - Twice it got `null`, so ari ended by a signal and not by its handler's `process.exit(143)`: once on Linux and once on macOS, in runs of unrelated branches.
  - The assertion printed only `null`, so the signal and ari's stderr were lost.
- **The worker crash test** (`tests/cli/workers-crash.test.ts`, "a worker that dies").
  - It checks `alive(pid)` once for each process of the killed agent group, right after the run ends.
  - SIGKILL is delivered asynchronously, and the background `sleep` becomes an orphan that `kill(pid, 0)` still sees until the system reaps it. On a loaded runner that takes longer than the check.

In `runTrustedProcess` (`src/services/agent-process.ts`), `onInterrupt(() => stopAgent(child))` runs only after `spawnProcess`, `startPump` and `startToken`. `startToken` can start `ps` synchronously on macOS. Until then no SIGTERM handler may be installed: `onInterrupt` installs the handlers only while a cleanup is registered. A signal in that window ends ari with the default action and leaves the agent's group running.

## Context

- `src/services/interrupts.ts`:
  - `onInterrupt` installs the SIGHUP, SIGINT and SIGTERM handlers when the first cleanup is registered, and removes them when the last is released.
  - The handler runs every cleanup, then calls `process.exit` with 128 plus the signal number.
- `runTrustedProcess` is the one path that starts agents, reviewers and trusted commands.
  - Its other exit paths call `release()` once.
  - The spawn failure path rethrows after closing the recorder.
- Signal handlers run on the event loop. The spawn, and the assignment of the child right after it, happen in the same synchronous turn as the registration, so a handler that runs finds the child set.
- Knowledge consulted:
  - the-design-gate-checks-structure-only: the review agent and the tests carry the weight here, not the gate.
  - no-source-or-test-file-may: the new test goes in a file of its own.

## Options

1. **Rerun the failed jobs.** It gets a green run but leaves the window open, and the next failure is as opaque as these.
2. **Add retries to the tests.** It hides real failures and weakens what the tests pin.
3. **Register before spawning, wait for reaping, and report the signal (chosen).**
   - It closes a real gap in the product.
   - It fixes the worker test's race by waiting, bounded by the existing `waitFor` timeout.
   - It makes the next SIGTERM failure say which signal ended ari and what ari printed.

## Decision

Option 3.

**`runTrustedProcess`:**
- It creates `const spawned: { child: Bun.Subprocess | null } = { child: null }` and registers `onInterrupt(() => (spawned.child === null ? undefined : stopAgent(spawned.child)))` before `spawnProcess`.
- It sets `spawned.child = child` right after the spawn.
- The spawn failure path calls `release()` before it rethrows.
- The later registration goes. Every other path keeps its single `release()`.

**A new test, `tests/cli/interrupt-at-start.test.ts`:**
- An agent whose first command is `kill -TERM "$PPID"`. Ten attempts on one started task each expect exit 143, a stopped background process when one started, and an unchanged `src/app.txt`.
- It cannot reproduce the CI timing on demand. It pins the earliest signal an agent can cause.

**`interrupt.test.ts`:** it asserts `{ exitCode, signal, stderr }` with `toMatchObject({ exitCode: 143 })`. The check is the same, and a failure now shows the signal and ari's stderr.

**`workers-crash.test.ts`:** it replaces the single `alive` check with `await waitFor(() => !group.some((pid) => alive(pid)), ...)`. It still requires every process of the group to end, within `waitFor`'s timeout.

## Acceptance criteria

- AC-1: `runTrustedProcess` registers its interrupt cleanup before it spawns the process, so a SIGTERM that the agent sends to ari the moment it starts ends `ari run` with exit 143, stops the agent's group and changes no file, in every one of ten attempts. A spawn that fails releases the cleanup.
- AC-2: The SIGTERM test for `ari run` and the worker crash test assert the same outcomes as before. They report the signal and stderr of an ari that did not exit 143, and wait for a killed agent group to be reaped instead of checking it once.
- AC-3: Agent runs, reviews and their stop on timeout behave as before.

## Scope

`src/services/agent-process.ts`, the new `tests/cli/interrupt-at-start.test.ts`, and the assertions in `tests/cli/interrupt.test.ts` and `tests/cli/workers-crash.test.ts`. `run.test.ts` and `review.test.ts` are locked.

## Risks and open questions

- **The CI cause is not proven.** Neither stress runs on macOS nor the new test reproduced a `null` exit. If the SIGTERM test fails again, its assertion will now name the signal and ari's stderr, which is the evidence for a follow-up.
- **Spawn failure.** A signal during a failed spawn runs a cleanup that finds no child and only exits with the signal's code, which is what an interrupt before any process does today.
