---
title: "Rerun a turn whose agent group vanished and bound the reruns of dying runs"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/run-loop.ts
  - packages/ariadne/src/services/run-turn.ts
  - packages/ariadne/src/services/run-queue/**
  - packages/ariadne/src/services/run-handshake.ts
  - packages/ariadne/src/services/run-workers.ts
  - packages/ariadne/src/services/run-worker-process.ts
  - packages/ariadne/src/services/agent-process.ts
  - packages/ariadne/src/services/interrupts.ts
  - packages/ariadne/src/commands/run.ts
  - packages/ariadne/tests/cli/run-recovery.test.ts
  - packages/ariadne/tests/cli/workers-interrupt.test.ts
  - packages/ariadne/tests/cli/run-rerun-*.test.ts
  - packages/ariadne/tests/helpers/**
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
  - packages/ariadne/README.md
  - packages/ariadne/AGENTS.md
  - .ari/designs/rerun-a-turn-whose-agent-group-vanished-and.md
lock:
  - packages/ariadne/tests/cli/run-queue.test.ts
  - packages/ariadne/tests/cli/run-resume.test.ts
  - packages/ariadne/tests/cli/run-resume-setup.test.ts
  - packages/ariadne/tests/cli/run-resume-waits.test.ts
  - packages/ariadne/tests/cli/run-resume-verify.test.ts
  - packages/ariadne/tests/cli/run-worktree-cleanup.test.ts
  - packages/ariadne/tests/cli/run-isolation-recovery.test.ts
  - packages/ariadne/tests/cli/run.test.ts
  - packages/ariadne/tests/cli/run-silent.test.ts
  - packages/ariadne/tests/cli/run-turns.test.ts
  - packages/ariadne/tests/cli/run-unattended.test.ts
  - packages/ariadne/tests/cli/run-people.test.ts
  - packages/ariadne/tests/cli/doctor-run.test.ts
  - packages/ariadne/tests/cli/workers-crash.test.ts
  - packages/ariadne/tests/cli/workers-resume.test.ts
  - packages/ariadne/tests/cli/workers-takeover.test.ts
  - packages/ariadne/tests/cli/workers-integration.test.ts
  - packages/ariadne/tests/cli/workers-waiting.test.ts
  - packages/ariadne/tests/cli/run-interrupt.test.ts
  - packages/ariadne/tests/cli/interrupt.test.ts
  - packages/ariadne/tests/cli/interrupt-at-start.test.ts
  - packages/ariadne/tests/cli/run-watch-signals.test.ts
  - packages/ariadne/tests/services/run-watch.test.ts
  - packages/ariadne/tests/services/run-watch-work.test.ts
  - packages/ariadne/tests/services/interrupts.test.ts
  - packages/ariadne/tests/cli/run-docs.test.ts
  - packages/ariadne/tests/cli/run-ledger-docs.test.ts
  - packages/ariadne/tests/cli/run-resume-docs.test.ts
  - packages/ariadne/tests/cli/run-cleanup-docs.test.ts
  - packages/ariadne/tests/cli/run-isolation-docs.test.ts
depends: []
criteria:
  - id: "AC-1"
    text: "A turn whose agent group ended while no run watched it is never settled from the tree that turn left: when recovery at the start of ari run --all finds the group gone (agent-gone or pid-reused), or a person's ari run in the task worktree takes over a lease whose agent group is gone, the task stays active and gets exactly one new turn whose prompt holds the interrupted line, the stage spends no attempt, and the task is integrated (or, for the takeover, ends done) once that turn finishes, also when the stage's checks already pass on the tree the dead turn left; the run loop resumes gone exactly as it resumes interrupted, through a RESUMED: Record<RunResume, Pending> map, and resumedProgress, which can no longer end a run, is deleted, while the settle resume still settles a turn that ended; run-recovery.test.ts gains (a) 'does not settle a task whose agent died before finishing its turn, even when its checks already pass' (the agent writes its file before it waits; agent-gone, exactly one new turn whose prompt holds the interrupted line, integrated) and (b) a person's takeover of a vanished turn (ari run --json in the worktree exits 0 after exactly one new turn with the interrupted line), each killing the whole agent group with process.kill(-group, SIGKILL), never only its leader, and waiting for the leader to die"
    checks: [recovery]
  - id: "AC-2"
    text: "An agent that dies at once on every rerun stays bounded: with no retries, after its first turn vanished, the next ari run --all ends the task unavailable after one new turn and the one after it ends the task blocked, with the action ari approve <id> --answer \"<answer>\", after one more, so two new turns in all; this is test (c) in run-recovery.test.ts"
    checks: [recovery]
  - id: "AC-3"
    text: "A run stopped by a signal that ari handles (SIGINT or SIGTERM to ari run --all, with or without --workers 2, and SIGINT to a person's ari run in a task worktree) records in the task's lease, from its interrupt clean-up, that it stopped the agent group itself; the next run lists no agent-gone entry for that task, resumes it with exactly one turn whose prompt holds the interrupted line, spends no attempt and never counts the interrupted run toward the bound of AC-4, so a person's Ctrl-C followed by one run that is killed during the task's turn leaves the task resumable, not blocked, and the run after that integrates it; no recovery detail says that an agent group ended on its own: the agent-gone detail reads 'the agent group <pgid> ended before its run recorded how the turn ended'; in workers-interrupt.test.ts the first turn of each task writes its file before it sleeps, so that the checks already pass, and the SIGINT and SIGTERM tests still resume both tasks next time with the interrupted line and keep their other assertions; a lease that never saw such an interrupt is written without any new key, so ari 0.10 still reads it, and any new lease key is optional, absent while unused and written only by storeLease"
    checks: [interrupts, bound]
  - id: "AC-4"
    text: "Reruns are bounded when the process that drives a task ends while the task's lease is running, other than through the interrupt clean-up of AC-3 (a run killed during or between the task's turns, a worker that crashed, a run whose recovery had promoted a creating lease to running, or an agent that outlived its run and that recovery stops as agent-stopped): the next run that resumes the lease from recovery's interrupted or gone mark adds 1 to the lease's skippedRuns, and when the count reaches SKIPPED_RUNS_BEFORE_BLOCK (2) that run starts no turn, blocks the task in its record with the skippedRuns question, clears the lease's agent slot together with the block, and reports the task blocked with the action ari approve <id> --answer \"<answer>\"; the question's cause is worded neutrally, so that it holds for every counted case and names no turn, signal, crash or run death that ari cannot tell apart; a lease that a skipped agent loop or a recovery error already counted, a settle resume and a resume after a person's action are not counted again; an agent that kills its run (the pid in lock.json) on every turn gets exactly 2 turns over 4 consecutive ari run --all, whether or not it wrote its file first, and the third and the fourth report the task blocked with that action and start no turn; an agent that kills its run and outlives it is bounded the same way; with --workers 2 an agent that kills its worker on every turn gets 2 turns and is then blocked; the run after the block lists no agent-gone entry for the task, and once a person answers in the worktree the next run resumes the task and integrates it"
    checks: [bound]
  - id: "AC-5"
    text: "A turn that settles inside a run resets the lease's skippedRuns to 0, so the bound never blocks a task that makes progress: a task whose first two runs each settle a turn and are then killed during the next turn is integrated by the third run instead of blocked, while a task whose killed runs settle no turn in between is blocked as AC-4 says"
    checks: [bound]
  - id: "AC-6"
    text: "A turn that timed out does not mark the lease's agent slot exited, so a run that dies during the timed-out turn's success-only settle is followed by recovery's agent-gone, not turn-settled, one rerun whose prompt holds the interrupted line, and no attempt spent: with run.turnTimeoutSeconds 2, an agent that sleeps 30 seconds on its first turn and a check that kills the run on its first call, the next ari run --all integrates the task with attempts 0 on the integration branch"
    checks: [attempts]
  - id: "AC-7"
    text: "A turn that exits non-zero and leaves the tree unchanged is treated like a timed-out turn: its slot is not marked exited before ari decides whether the turn is silent, so a run that dies before such a turn settles is followed by one rerun whose prompt holds the interrupted line and spends no attempt, instead of a full settle without a turn; a turn that finished, or that exited non-zero after it changed the tree, is still marked exited and is settled without a new turn after its run died, as the existing test 'settles a stage whose turn had ended without a new turn' shows; a test kills the run between such a turn's exit and its settle and asserts the rerun and attempts 0, or, when no public boundary can hold that window reliably, a focused test of the turn's hooks asserts for each way a turn ends whether the slot is marked exited"
    checks: [attempts, recovery]
  - id: "AC-8"
    text: "The locked queue, run, worker, interrupt, watch and documentation suites pass unchanged; run-recovery.test.ts and workers-interrupt.test.ts keep every existing test and assertion; records, leases and reports that ari 0.10 wrote still read; every behaviour of AC-1 to AC-7 has a regression test that fails on the code before this task"
    checks: [queue-unchanged, run-unchanged, workers-unchanged, signals-unchanged]
  - id: "AC-9"
    text: "docs/reference.md (recovery at the start of a run, the takeover row of the lease table, the skippedRuns paragraph, How a lease moves on, the blocked row of What a person does, and the run state for any new lease key), docs/design.md (unattended runs), README.md (the vanished turn, Ctrl-C, the 2 runs in a row and the upgrade note for any new lease key) and packages/ariadne/AGENTS.md (the storeLease rule for any new key and the blocks that a run writes itself) say that a turn whose agent group ended while no run watched it is never settled from the tree it left but gets one turn with the interrupted line and spends no attempt, that a person who finished the work runs ari done in the worktree and the next run commits it without a turn, that a run, a worker or a takeover that ends while it drives a task, other than through a Ctrl-C or SIGTERM that ari handles, counts toward the 2 runs in a row and that a settled turn resets the count, and that a turn that timed out or exited non-zero without changing the tree spends no attempt when its run dies before it settles; a new documentation test asserts these texts and the command drift test passes"
    checks: [docs]
checks:
  recovery:
    run: bun test packages/ariadne/tests/cli/run-recovery.test.ts --timeout 30000
    expect: pass
    timeout: 900
  interrupts:
    run: bun test packages/ariadne/tests/cli/workers-interrupt.test.ts --timeout 30000
    expect: pass
    timeout: 600
  bound:
    run: bun test packages/ariadne/tests/cli/run-rerun-bound.test.ts --timeout 30000
    expect: pass
    timeout: 900
  attempts:
    run: bun test packages/ariadne/tests/cli/run-rerun-attempts.test.ts --timeout 30000
    expect: pass
    timeout: 600
  queue-unchanged:
    run: bun test packages/ariadne/tests/cli/run-queue.test.ts packages/ariadne/tests/cli/run-resume.test.ts packages/ariadne/tests/cli/run-resume-setup.test.ts packages/ariadne/tests/cli/run-resume-waits.test.ts packages/ariadne/tests/cli/run-resume-verify.test.ts packages/ariadne/tests/cli/run-worktree-cleanup.test.ts packages/ariadne/tests/cli/run-isolation-recovery.test.ts --timeout 30000
    expect: pass
    timeout: 900
  run-unchanged:
    run: bun test packages/ariadne/tests/cli/run.test.ts packages/ariadne/tests/cli/run-silent.test.ts packages/ariadne/tests/cli/run-turns.test.ts packages/ariadne/tests/cli/run-unattended.test.ts packages/ariadne/tests/cli/run-people.test.ts packages/ariadne/tests/cli/doctor-run.test.ts --timeout 30000
    expect: pass
    timeout: 900
  workers-unchanged:
    run: bun test packages/ariadne/tests/cli/workers-crash.test.ts packages/ariadne/tests/cli/workers-resume.test.ts packages/ariadne/tests/cli/workers-takeover.test.ts packages/ariadne/tests/cli/workers-integration.test.ts packages/ariadne/tests/cli/workers-waiting.test.ts --timeout 30000
    expect: pass
    timeout: 900
  signals-unchanged:
    run: bun test packages/ariadne/tests/cli/run-interrupt.test.ts packages/ariadne/tests/cli/interrupt.test.ts packages/ariadne/tests/cli/interrupt-at-start.test.ts packages/ariadne/tests/cli/run-watch-signals.test.ts packages/ariadne/tests/services/run-watch.test.ts packages/ariadne/tests/services/run-watch-work.test.ts packages/ariadne/tests/services/interrupts.test.ts --timeout 30000
    expect: pass
    timeout: 900
  docs:
    run: bun test packages/ariadne/tests/cli/run-rerun-docs.test.ts packages/ariadne/tests/cli/run-docs.test.ts packages/ariadne/tests/cli/run-ledger-docs.test.ts packages/ariadne/tests/cli/run-resume-docs.test.ts packages/ariadne/tests/cli/run-cleanup-docs.test.ts packages/ariadne/tests/cli/run-isolation-docs.test.ts packages/ariadne/tests/cli/command-drift.test.ts --timeout 30000
    expect: pass
    timeout: 300
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
When a run dies while a task's agent group is running and the group then ends with nobody watching, the next run's recovery reports `agent-gone` or `pid-reused` (or a person's `ari run` takes the worktree over), and the run loop settles the stage without a turn from the tree the dead turn left. When the checks pass on that tree, the task is marked done and integrated although no agent finished its turn, even when no agent changed anything. A person's Ctrl-C reaches the same path: the interrupt clean-up stops the agent group without marking the lease, so the next run also says that the group ended on its own. Nothing bounds a run that dies during the task's turn in every run: each `ari run --all`, and each pass of a watch, pays for a turn, no lease counter moves and no person is told; this holds today whenever the agent outlives its run or the checks fail on the partial tree, and resuming vanished turns would widen it. A timed-out turn's lease slot is also marked exited before its success-only settle, so a run that dies during that settle is followed by a full settle that spends an attempt the live run would not have spent, and an exit-non-zero turn on an unchanged tree has the same window.

This task resumes a vanished turn exactly like an interrupted one, records a handled interrupt in the lease so that it is never mistaken for a dead run, bounds the reruns through the lease's `skippedRuns` with a neutral question and the answer action, resets that count whenever a turn settles, and marks the agent slot exited only for turns that get a full settle. The design is `.ari/designs/rerun-a-turn-whose-agent-group-vanished-and.md`.

A reviewer verifies it with `tests/cli/run-recovery.test.ts` (a vanished turn whose checks already pass, a person's takeover of a vanished turn, an agent that dies at once on every rerun), `tests/cli/workers-interrupt.test.ts` (the first turn writes its file before it sleeps), `tests/cli/run-rerun-bound.test.ts` (an agent that kills its run on every turn, with and without outliving it, a worker killed on every turn, a Ctrl-C of `ari run --all` and of a person's `ari run` in the worktree, each followed by one killed run, the cleared slot and the answer after the block, and the reset after a settled turn), `tests/cli/run-rerun-attempts.test.ts` (a run that dies during a timed-out turn's settle, and one that dies after an exit-non-zero turn on an unchanged tree) and `tests/cli/run-rerun-docs.test.ts`. Every test that kills an agent group kills the whole group with `process.kill(-group, SIGKILL)` and waits for its leader to die. Each new test fails on the code before this task. The locked queue, run, worker, interrupt, watch and documentation suites pass unchanged, and `run-recovery.test.ts` and `workers-interrupt.test.ts` keep every existing test and assertion.
