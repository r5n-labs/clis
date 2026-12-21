# Close the remaining TLA finding gaps

## Problem

Commit 84e747b6 fixed hydra's break of an abandoned lock: after two crashes (a holder killed holding `.hydra.lock`, a breaker killed holding its takeover guard) two live contenders could both enter `withRunnerLock`, and two supervisors could take `supervisor/.pid`. The completeness audit found two gaps in how that fix is pinned:

- The regression test at `packages/hydra/tests/runner-lock.test.ts` ("keeps one holder when a waiter acts late ...") orders the two in-process waiters with `Bun.sleep` delays inside mocked `unlink` calls and a read counter. On the code before 84e747b6 it misses the double holder in about one run in ten, so it does not reliably fail on the previous behaviour, which the repository's testing rules require.
- `acquireSupervisorLock` in `packages/hydra/src/supervisor/lock.ts` breaks its pid file with the same `breakStaleLock`, but no test runs the two-crash scenario against it.

## Context

- `packages/hydra/src/providers/runner-lock.ts`: `createExclusive` (staging file `<path>.<pid>.<uuid>` linked into place), `breakStaleLock` with keyed generation guards `<lock>.break-<key>-<n>`, and `abandonedHolder`. The code before 84e747b6 used one guard `<lock>.break`, removed a guard it had judged dead by content and path, and removed the lock by content and path under the guard.
- `packages/hydra/src/supervisor/lock.ts`: five attempts, `SupervisorRunning` when `pidFileState` reports a live supervisor with another pid, and a stale rule that treats this process's own pid as stale. Two contenders in one process would therefore treat each other's pid file as their own leftover, so a supervisor test needs separate processes.
- `packages/hydra/tests/helpers/breaker.ts` and `packages/hydra/tests/fixtures/stalled-breaker.ts`: `crashedBreaker(kind, directory)` runs a real breaker that is killed at its removal of the lock, leaving a dead breaker's guard; it works on both the old and the new code.
- `packages/core/tests/fixtures/lock-holder.ts` with `packages/core/tests/util/file-lock.test.ts`, and the holder script in `packages/ariadne/tests/services/record-lock.test.ts`: each contender is a process with named pause points in its mocked fs calls; it writes `<name>.<point>` to a control directory and waits for `<name>.<point>.go`; the test orders the contenders by writing those files.
- Knowledge consulted: none of the committed entries covers hydra's runner lock or its tests.

## Options

1. **Process contenders driven by pause points, released on the other contender's progress.** A fixture runs `withRunnerLock` or `acquireSupervisorLock` with mocked `unlink` (pause at the first guard removal and at the first lock removal) and mocked `readFile` (count reads of the lock). The test releases each pause when the other contender reaches the step the old interleaving needs, or when it shows it can no longer get there: it holds the lock, has exited, or has read the lock several more times than any path of the old code reads it before that step, which only a waiter polling behind a live holder does. The old code then follows one fixed order every run; the new code, whose contenders never reach some of those steps, is released by the progress fallback. Costs a fixture and process start-up per test, and a few hundred milliseconds of polling on the new code.
2. **Keep the in-process test and replace the sleeps with promise gates.** Tag each contender with `AsyncLocalStorage` and gate the same steps on promises. Cheaper, but it cannot cover the supervisor (one process has one pid), and gates keyed to old-code steps deadlock on the new code unless they carry the same progress fallback, so it saves nothing over option 1.
3. **Raise the delays or repeat the timing-based test.** Makes a miss rarer, never impossible, and slows the suite.

## Decision

Option 1. It is the pattern core's and ariadne's lock tests already use, it is the only one that covers the supervisor, and it fixes the old code's interleaving by events rather than time: on the old code, the first contender's removal of the dead guard waits until the second has judged that guard dead too, the second's removal of that guard waits until the first has taken a new guard and reached the removal of the lock, the first's removal of the lock waits until the second, now under the guard it took after removing the first's, has also reached the removal of the lock, the second's removal waits until the first holds, and the first holds until the second holds. Each step reads the lock at most three times before the event it waits for, so a fallback of four reads never fires early on the old code. The timing-based test and its now unused constants are removed; the other runner lock tests stay.

## Acceptance criteria

- AC-1: The runner two-crash test drives two contender processes by pause points released only on the other's progress; on the code before 84e747b6 both hold `withRunnerLock` at once on every run, and on the current code one holds at a time, both get in and nothing is left beside the lock.
- AC-2: The same scenario against `acquireSupervisorLock` puts two supervisors in at once on every run of the old code, and on the current code one takes the pid file, the other refuses with `SupervisorRunning`, and the supervisor directory is empty after the holder releases.
- AC-3: The timing-based two-crash test is gone and the other runner lock tests pass unchanged.

## Scope

- `packages/hydra/tests/fixtures/lock-contender.ts`: new contender process with pause points and a read counter, for both the runner lock and the supervisor's pid file.
- `packages/hydra/tests/lock-two-crashes.test.ts`: new test file with the scheduler and the two scenarios.
- `packages/hydra/tests/runner-lock.test.ts`: remove the timing-based test and the constants and helpers only it used.
- `packages/hydra/tests/helpers/**`: shared helpers, if the new test needs them.
- Left alone: all production code, the docs, and every other package. The uncommitted `.ari/knowledge/*.md` changes written by the earlier sleep pass and the earlier task's design sentence on pid reuse are for a person to settle.

## Risks and open questions

- The supervisor contender that loses has five attempts 50 ms apart; the read fallback lets the winner go after two of them, so the loser still has attempts left to see the winner's live pid file and refuse with `SupervisorRunning`. If a loaded host makes it run out first it would fail with `SupervisorLockContended`, which the test would report as a failure rather than hide.
- Showing the test fails on the old code needs a throwaway copy of the source at 84e747b6^ with the new test files laid over it; that check is run by hand, not by a gate.
