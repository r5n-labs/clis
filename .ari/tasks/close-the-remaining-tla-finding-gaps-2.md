---
title: "Close the remaining TLA finding gaps"
pack: "autonomous"
priority: "high"
scope: ["packages/hydra/tests/runner-lock.test.ts", "packages/hydra/tests/lock-two-crashes.test.ts", "packages/hydra/tests/helpers/**", "packages/hydra/tests/fixtures/**"]
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "The two-crash regression test of the runner lock drives two contender processes through pause points in their unlink calls and releases each pause only on the other contender's progress, never on a delay: on the code before 84e747b6 it puts both contenders in withRunnerLock at once on every run, and on the current code exactly one holds at a time, both get in and nothing is left beside the lock"
    checks: [two-crashes, repeated]
  - id: "AC-2"
    text: "The same two-crash scenario runs against acquireSupervisorLock with a supervisor pid file and a guard left by crashedBreaker('supervisor', ...): on the code before 84e747b6 both contenders take the pid file at once on every run, and on the current code exactly one takes it, the other refuses with SupervisorRunning, and the supervisor directory is empty once the holder releases"
    checks: [two-crashes, repeated]
  - id: "AC-3"
    text: "The timing-based two-crash test, which slept to order the waiters and missed the old bug in about one run in ten, is gone, and the other runner lock tests pass unchanged"
    checks: [lock]
checks:
  two-crashes:
    run: bun test packages/hydra/tests/lock-two-crashes.test.ts --timeout 60000
    expect: pass
    timeout: 300
  repeated:
    run: bun test packages/hydra/tests/lock-two-crashes.test.ts --timeout 60000 --rerun-each 10
    expect: pass
    timeout: 900
  lock:
    run: bun test packages/hydra/tests/runner-lock.test.ts packages/hydra/tests/runner-races.test.ts --timeout 90000
    expect: pass
    timeout: 900
invariants:
  - bun check
  - bun biome check packages/hydra
  - bun run lint:size
budget:
  attempts: 3
---
The completeness audit found that hydra's two-crash regression test (a runner lock left by a dead holder plus a takeover guard left by a breaker that died while breaking it) ordered the two waiters with sleeps, so on the code before 84e747b6 it missed the double holder in about one run in ten, and that the supervisor's pid file, which breaks with the same `breakStaleLock`, had no two-crash test at all.

The change replaces that test with one that runs each contender as a real process (`tests/fixtures/lock-contender.ts`) whose mocked `unlink` pauses at its first guard removal and its first lock removal, and whose mocked `readFile` counts its reads of the lock. The test releases each pause on the other contender's step (it reached its own pause, holds the lock, has exited, or has read the lock several more times, which only a waiter blocked behind a live holder does). It runs the scenario for both `withRunnerLock` and `acquireSupervisorLock`. Production code is unchanged.

A reviewer verifies it by copying the test, the fixture and the helpers onto the source of 84e747b6^ and running it repeatedly: every run reports two holders at once. On this branch every run passes.
