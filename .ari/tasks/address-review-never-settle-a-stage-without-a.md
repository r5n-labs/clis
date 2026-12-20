---
title: "Address review: Never settle a stage without a turn after a crash"
pack: "basic"
priority: "high"
scope: ["packages/ariadne/src/services/agent-process.ts", "packages/ariadne/src/services/run-handshake.ts", "packages/ariadne/src/services/run-owner.ts", "packages/ariadne/src/services/run-queue/**", "packages/ariadne/src/commands/run.ts", "packages/ariadne/tests/cli/run-spawn-gate.test.ts", "packages/ariadne/tests/cli/run-plain-owner.test.ts", "packages/ariadne/tests/cli/run-crash-recovery.test.ts", "packages/ariadne/docs/reference.md", "packages/ariadne/docs/design.md"]
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "The crash path of the spawn gate (ari killed after it started a leased agent's shell and before the lease names its group) is pinned by a test that runs on Linux and macOS alike: no agent program runs, and the next run starts exactly one agent and integrates the task"
    checks: [spawn-gate]
  - id: "AC-2"
    text: "A gated agent starts like an ungated one: an executable text file without a shebang fails with AgentStartFailed instead of running as a shell script, a program whose name begins with '-' starts as that program, and a gate whose shell died before ari opened it neither throws nor leaves an unhandled rejection, so the turn is a fault that the run retries"
    checks: [spawn-gate]
  - id: "AC-3"
    text: "A plain 'ari run' records its agent group in ari/run-owner.json and starts that agent behind the same gate; a plain run that takes the checkout over from a dead one stops the dead run's agent group while its leader keeps the recorded start token, and refuses with RunInProgress, naming the group, while the group lost its leader but still has members, so a checkout never holds two agents"
    checks: [plain-owner]
  - id: "AC-4"
    text: "Recovery that finds a turn's result already in the task record reports it under recovered with kind turn-recorded, and the reference's recovery paragraph names that exception to settling an ended turn"
    checks: [recovery]
  - id: "AC-5"
    text: "Recovery, rerun bound, takeover, worker, interrupt, plain run and review behaviour covered by the existing tests, including the first round's crash recovery tests and #192's vanished-turn reruns, is unchanged"
    checks: [unchanged, unchanged-docs, agent-process]
checks:
  recovery:
    run: bun test packages/ariadne/tests/cli/run-crash-recovery.test.ts --timeout 180000
    expect: pass
    timeout: 900
  spawn-gate:
    run: bun test packages/ariadne/tests/cli/run-spawn-gate.test.ts --timeout 180000
    expect: pass
    timeout: 900
  plain-owner:
    run: bun test packages/ariadne/tests/cli/run-plain-owner.test.ts --timeout 180000
    expect: pass
    timeout: 600
  agent-process:
    run: bun test packages/ariadne/tests/services/agent-process.test.ts packages/ariadne/tests/services/run-watch.test.ts --timeout 60000
    expect: pass
    timeout: 300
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
The review of the first round (task never-pass-a-run-stage-without-a-turn) approved findings A to D and raised five minor issues; this task closes the four that need code or docs.

- **The gate's crash path ran only on macOS.** Its test killed ari through a `ps` shim at the start-token read, which Linux takes from `/proc`. The new test holds the lease's lock from a `git` shim at the turn's first tree hash, so ari blocks in `onSpawn` with the gated shell started, and kills ari there on every platform.
- **The shell changed how an agent starts.** `sh` runs an executable text file without a shebang as a script where `posix_spawn` fails with ENOEXEC, reads a program named `-x` as an option of `exec`, and a failed write to a dead gate could throw. ari now refuses such a file with `AgentStartFailed` before it spawns, passes the resolved path for a program that begins with `-`, and ignores a gate whose shell is gone, so the turn is a fault.
- **A plain run's orphaned agent.** `ari/run-owner.json` records the agent group, the plain run is gated too, and a takeover stops a live orphan or refuses while its members run.
- **Silent recovery.** The `recorded` mark adds a `turn-recorded` entry and the reference's recovery paragraph names it.

The fifth issue, untracked files of an abandoned earlier task in this worktree, is left alone: ari offers no command that deletes a task and its files may be changed only by ari, so they stay untracked and are never staged.
