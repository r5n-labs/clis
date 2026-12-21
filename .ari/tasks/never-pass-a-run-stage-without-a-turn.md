---
title: "Never pass a run stage without a turn after a crash"
pack: "autonomous"
priority: "high"
scope: ["packages/ariadne/src/services/run-loop.ts", "packages/ariadne/src/services/run-turn.ts", "packages/ariadne/src/services/agent-process.ts", "packages/ariadne/src/services/run-handshake.ts", "packages/ariadne/src/services/run-owner.ts", "packages/ariadne/src/services/run-queue/**", "packages/ariadne/src/commands/run.ts", "packages/ariadne/tests/cli/run-crash-recovery.test.ts", "packages/ariadne/tests/cli/run-spawn-gate.test.ts", "packages/ariadne/tests/cli/run-plain-owner.test.ts", "packages/ariadne/docs/reference.md", "packages/ariadne/docs/design.md"]
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "A run that dies after a turn's stage result reached the task record (written by the run's own settle or by the agent's 'ari done') but before the lease dropped the agent resumes with a new agent turn in the stage the record is now in, through 'ari run --all', through a worker process and through 'ari run' in the task worktree; no stage passes without an agent turn in it"
    checks: [recovery]
  - id: "AC-2"
    text: "A run that dies after its settle recorded a failed attempt resumes with a turn whose prompt holds that failure, so each attempt follows an agent turn and a budget of 2 allows two turns"
    checks: [recovery]
  - id: "AC-3"
    text: "A task agent driven under a lease starts its program only after the lease names its process group: a run killed before that write leaves no agent program running, and the next run starts exactly one agent for the task"
    checks: [spawn-gate]
  - id: "AC-4"
    text: "A plain 'ari run' outside a task worktree owns its checkout with a pid and start token: a second 'ari run' there refuses with RunInProgress and starts no agent while the owner lives, and a run whose owner died is taken over"
    checks: [plain-owner]
  - id: "AC-5"
    text: "Recovery, rerun bound, takeover, worker, interrupt, plain run and review behaviour covered by the existing tests (including those of #192's vanished-turn reruns) is unchanged"
    checks: [unchanged, unchanged-docs]
checks:
  recovery:
    run: bun test packages/ariadne/tests/cli/run-crash-recovery.test.ts --timeout 180000
    expect: pass
    timeout: 900
  spawn-gate:
    run: bun test packages/ariadne/tests/cli/run-spawn-gate.test.ts --timeout 180000
    expect: pass
    timeout: 600
  plain-owner:
    run: bun test packages/ariadne/tests/cli/run-plain-owner.test.ts --timeout 180000
    expect: pass
    timeout: 600
  unchanged:
    run: bun test packages/ariadne/tests/cli/run-recovery.test.ts packages/ariadne/tests/cli/run-rerun-attempts.test.ts packages/ariadne/tests/cli/run-rerun-bound.test.ts packages/ariadne/tests/cli/run-resume.test.ts packages/ariadne/tests/cli/workers-takeover.test.ts packages/ariadne/tests/cli/workers-crash.test.ts packages/ariadne/tests/cli/workers-resume.test.ts packages/ariadne/tests/cli/run.test.ts packages/ariadne/tests/cli/run-silent.test.ts packages/ariadne/tests/cli/run-interrupt.test.ts packages/ariadne/tests/cli/interrupt.test.ts packages/ariadne/tests/cli/interrupt-at-start.test.ts packages/ariadne/tests/cli/review.test.ts --timeout 180000
    expect: pass
    timeout: 2400
  unchanged-docs:
    run: bun test packages/ariadne/tests/cli/run-docs.test.ts packages/ariadne/tests/cli/run-rerun-docs.test.ts packages/ariadne/tests/cli/run-resume-docs.test.ts --timeout 60000
    expect: pass
    timeout: 600
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 3
---
TLA+ model checking of the run loop and its crash recovery (models run-recovery and lease-ownership) found four ways a crash or a second run breaks the promise that every stage result follows an agent turn and that one task has one agent. #192 already resumes a vanished turn with an interrupted turn and bounds a driver that keeps dying; these four remain on top of it.

- **A stage passes without a turn.** The lease keeps `agent.exited: true` after the turn's result is already in the record. If ari dies between that write and `onSettled`, recovery resumes with `settle`, and `settleWithoutTurn` runs the gates of the stage the record has moved to: on an unchanged tree they pass, so the task can be done and integrated with no turn in its last stage.
- **One turn spends two attempts.** In the same window with a failed settle, recovery settles the same tree again, so a budget of 2 blocks after a single turn.
- **Two agents for one task.** The agent starts before `onSpawn` writes its group into the lease; a crash in that window leaves an orphan agent that the next run cannot see, and it starts a second one.
- **Two plain runs in one checkout.** A plain `ari run` outside a task worktree takes no lock and no lease, so a second one starts its own agent on the same files.

A reviewer can verify each with the focused tests: they kill ari at the exact window through a `git` or `ps` shim, or start a second run while the first agent waits.
