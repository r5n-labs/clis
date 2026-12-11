---
title: "Listen for interrupts before an agent starts"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/agent-process.ts
  - packages/ariadne/tests/cli/interrupt-at-start.test.ts
  - packages/ariadne/tests/cli/interrupt.test.ts
  - packages/ariadne/tests/cli/workers-crash.test.ts
lock:
  - packages/ariadne/tests/cli/run.test.ts
  - packages/ariadne/tests/cli/review.test.ts
depends: []
criteria:
  - id: "AC-1"
    text: "runTrustedProcess registers its interrupt cleanup before it spawns the process, so a SIGTERM that the agent sends to ari the moment it starts ends 'ari run' with exit 143, stops the agent's group and changes no file, in every one of ten attempts; a spawn that fails releases the cleanup"
    checks: [at-start]
  - id: "AC-2"
    text: "The SIGTERM test for 'ari run' and the worker crash test assert the same outcomes as before, but report the signal and stderr of an ari that did not exit 143, and wait for a killed agent group to be reaped instead of checking it once"
    checks: [interrupts, crash]
  - id: "AC-3"
    text: "Agent runs, reviews and their stop on timeout behave as before"
    checks: [unchanged]
checks:
  at-start:
    run: bun test packages/ariadne/tests/cli/interrupt-at-start.test.ts --timeout 120000
    expect: pass
    timeout: 300
  interrupts:
    run: bun test packages/ariadne/tests/cli/interrupt.test.ts --timeout 60000
    expect: pass
    timeout: 300
  crash:
    run: bun test packages/ariadne/tests/cli/workers-crash.test.ts --timeout 120000
    expect: pass
    timeout: 600
  unchanged:
    run: bun test packages/ariadne/tests/cli/run.test.ts packages/ariadne/tests/cli/review.test.ts --timeout 60000
    expect: pass
    timeout: 600
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 3
---
Since the test suite runs in parallel worker processes, two ariadne tests have failed intermittently on loaded CI runners.

- **The SIGTERM test for `ari run`.** It saw ari end by a signal (exit code `null`) instead of 143, and the assertion did not say which signal.
- **The worker crash test.** It checked once, right after the run ended, that the killed agent group was gone. An orphaned process stays visible until the system reaps it.

`runTrustedProcess` also registered its interrupt cleanup only after the spawn, the output pump and the start token, so a signal in that window ended ari without stopping the agent. The window is closed regardless of whether it caused the CI failure. The tests now wait for reaping and report what ended ari.
