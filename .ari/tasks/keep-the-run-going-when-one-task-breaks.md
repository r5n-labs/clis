---
title: "Keep the run going when one task breaks"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/run-queue/**
  - packages/ariadne/src/services/run-workers.ts
  - packages/ariadne/src/services/interrupts.ts
  - packages/ariadne/src/services/runner.ts
  - packages/ariadne/src/services/agent-process.ts
  - packages/ariadne/src/services/run-watch/**
  - packages/ariadne/src/services/run-notify/notifier.ts
  - packages/ariadne/src/commands/run-render.ts
  - packages/ariadne/tests/cli/run-isolation*.test.ts
  - packages/ariadne/tests/cli/run-interrupt.test.ts
  - packages/ariadne/tests/cli/run-watch-isolation.test.ts
  - packages/ariadne/tests/services/run-watch-backoff.test.ts
  - packages/ariadne/tests/services/run-watch-refusals.test.ts
  - packages/ariadne/tests/services/run-watch-signature.test.ts
  - packages/ariadne/tests/services/interrupts.test.ts
  - packages/ariadne/tests/helpers/**
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
  - packages/ariadne/README.md
  - packages/ariadne/AGENTS.md
  - .ari/designs/keep-the-run-going-when-one-task-breaks.md
lock:
  - packages/ariadne/tests/cli/run-queue.test.ts
  - packages/ariadne/tests/cli/run-recovery.test.ts
  - packages/ariadne/tests/cli/run-integration.test.ts
  - packages/ariadne/tests/cli/run-worktrees.test.ts
  - packages/ariadne/tests/cli/workers-interrupt.test.ts
  - packages/ariadne/tests/cli/workers-crash.test.ts
  - packages/ariadne/tests/cli/workers-integration.test.ts
  - packages/ariadne/tests/cli/run-watch-signals.test.ts
  - packages/ariadne/tests/cli/run-watch-usage.test.ts
  - packages/ariadne/tests/services/run-watch.test.ts
  - packages/ariadne/tests/services/runner.test.ts
  - packages/ariadne/tests/cli/run-docs.test.ts
  - packages/ariadne/tests/cli/run-ledger-docs.test.ts
depends: [resume-a-stranded-run-lease-once-its-cause]
criteria:
  - id: "AC-1"
    text: "An Exit thrown while the one-worker loop or the supervisor starts, resumes or integrates one task, or while the supervisor takes back and settles a worker that exited, ends only that task: its lease becomes skipped with the error's message and hint and the task worktree as reason and a null action (a bare skipped entry when the task has no lease, or when its lease cannot be read or written), queue.current is cleared, the task is not tried again in that run, and the run goes on with the other tasks and ends finished; this holds with one worker and with --workers 2, both for a task whose lease lock a live unrelated process holds when the task starts and for an Exit from the integration of a finished task; an error that is not an Exit still ends the run as RunFailed"
    checks: [isolation]
  - id: "AC-2"
    text: "A task worktree whose .ari/config.json, contract, record, lease lock or git link cannot be read never fails a run: every git query that ari runs in a task worktree (revision, ancestor and the git-path lookups included) fails with RunGitFailed instead of a plain error; recovery of any lease (including a creating lease, a lease whose worktree is gone and a lease whose lock cannot be taken) turns an Exit into that task's worktree being kept with the cause, and its lease skipped when it can be written; an integration lease whose worktree cannot be queried is taken up so that the per-task boundary records its cause; the final listing leaves out that worktree's drafts and adds one report warning naming the worktree and the cause, and the run ends finished; the watch signature records a worktree it cannot query as a value instead of ending the watch; in the broken-config-state scenario (a turn writes { into the task's .ari/config.json) the first run and the next run both end finished, the task is skipped with a reason that names .ari/config.json and the other task is integrated, and a task worktree whose .git link names a deleted administrative directory leaves the run finished with the other task integrated"
    checks: [isolation-recovery]
  - id: "AC-3"
    text: "After ari handles SIGINT, SIGTERM or SIGHUP, nothing that the signal caused reaches a caller or a record: runCommand, runLimited and every git call of the run queue wait for the process to exit instead of returning or throwing once a signal was handled, as do integrationFailure, discard, the loop and worker failure paths, the per-task boundary of AC-1, runQueue's error path and the end of the run, so no lease, report entry, run state or notification records a failure that follows from the signal; in the interrupt-verify scenario the supervisor exits 143 while it re-verifies a rebased task, the task's lease keeps the state, step and reason it had before the signal, and the next run verifies the task again and integrates it; a SIGTERM during a slow run.setup under --workers 2 records no setup failure; a SIGINT sent to the whole process group of ari run --all --workers 2 while it adds a task worktree exits 130 with the report interrupted, no run event, the task's lease still creating, and the next run integrates the task"
    checks: [interrupt]
  - id: "AC-4"
    text: "A failed watch pass (a report whose state is failed, or no report) no longer ends ari run --all --watch: the next pass starts after min(interval x 2^(n-1), 3600) seconds, where n counts failed passes in a row, or as soon as the watched state changes from the state after the failed pass; a pass that ran resets the count; the log line reads '<cause>; trying again in <seconds>s'; a refused error document and a stopped queue still end the watch as before; in the watch-broken scenario the watch keeps running with every pass finished while the broken task stays skipped and the other task is integrated"
    checks: [watch-backoff, watch-isolation]
  - id: "AC-5"
    text: "docs/reference.md, docs/design.md and README.md say that an unreadable task worktree, a failing git command in it or any other expected error stops only that task, that an interrupt records nothing it caused, and how the watch backs off after failed passes instead of ending after three, the package's AGENTS.md says that revision and ancestor raise RunGitFailed too, and the new documentation test asserts these texts and that the three-strikes sentences are gone; the tests of the earlier task of this area, the locked queue, worker, watch and runner suites pass unchanged and the command drift test passes"
    checks: [earlier, queue-unchanged, watch-unchanged, docs]
checks:
  isolation:
    run: bun test packages/ariadne/tests/cli/run-isolation.test.ts --timeout 30000
    expect: pass
    timeout: 900
  isolation-recovery:
    run: bun test packages/ariadne/tests/cli/run-isolation-recovery.test.ts packages/ariadne/tests/services/run-watch-signature.test.ts --timeout 30000
    expect: pass
    timeout: 900
  interrupt:
    run: bun test packages/ariadne/tests/cli/run-interrupt.test.ts packages/ariadne/tests/services/interrupts.test.ts --timeout 30000
    expect: pass
    timeout: 900
  watch-backoff:
    run: bun test packages/ariadne/tests/services/run-watch-backoff.test.ts packages/ariadne/tests/services/run-watch-refusals.test.ts --timeout 30000
    expect: pass
    timeout: 300
  watch-isolation:
    run: bun test packages/ariadne/tests/cli/run-watch-isolation.test.ts --timeout 30000
    expect: pass
    timeout: 600
  earlier:
    run: bun test packages/ariadne/tests/cli/run-resume.test.ts packages/ariadne/tests/cli/run-resume-setup.test.ts packages/ariadne/tests/cli/run-resume-waits.test.ts packages/ariadne/tests/cli/run-resume-verify.test.ts packages/ariadne/tests/cli/run-resume-docs.test.ts packages/ariadne/tests/cli/workers-resume.test.ts packages/ariadne/tests/services/run-watch-work.test.ts --timeout 30000
    expect: pass
    timeout: 900
  queue-unchanged:
    run: bun test packages/ariadne/tests/cli/run-queue.test.ts packages/ariadne/tests/cli/run-recovery.test.ts packages/ariadne/tests/cli/run-integration.test.ts packages/ariadne/tests/cli/run-worktrees.test.ts packages/ariadne/tests/cli/workers-interrupt.test.ts packages/ariadne/tests/cli/workers-crash.test.ts packages/ariadne/tests/cli/workers-integration.test.ts --timeout 30000
    expect: pass
    timeout: 900
  watch-unchanged:
    run: bun test packages/ariadne/tests/cli/run-watch-signals.test.ts packages/ariadne/tests/cli/run-watch-usage.test.ts packages/ariadne/tests/services/run-watch.test.ts packages/ariadne/tests/services/runner.test.ts --timeout 30000
    expect: pass
    timeout: 600
  docs:
    run: bun test packages/ariadne/tests/cli/run-isolation-docs.test.ts packages/ariadne/tests/cli/run-docs.test.ts packages/ariadne/tests/cli/run-ledger-docs.test.ts packages/ariadne/tests/cli/command-drift.test.ts --timeout 30000
    expect: pass
    timeout: 300
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
Several places still turn one task's expected error into a failed run. `queue.ts` `listings` reads every task worktree's configuration without a guard, so one worktree with an unreadable `.ari/config.json` makes every later run `failed`, and three failed passes then end `--watch`. An `Exit` from claiming a lease, `showTask`, `readRecord` or `revisionOrFail` while a task is started, resumed or integrated reaches `runQueue` and fails the whole run, and so does a lease lock that `ownLease` cannot take during recovery. `revision`, `ancestor` and the rebase probe throw plain errors in a task worktree whose git link is broken, which no guard catches. A SIGTERM while the supervisor re-verifies a rebased task kills the check through `runCommand`'s interrupt handler, and the killed check is recorded as a verify failure that nothing retries; a Ctrl-C to the terminal also kills ari's own git children, whose plain errors reach `finish`, which reports the run `failed` and sends a run event.

This task puts a per-task error boundary around every task start and worker settle, makes recovery, the final listing and the watch signature tolerate any unreadable worktree, makes every git query in a task worktree fail as `RunGitFailed`, makes the process wait for the interrupt handler's exit instead of recording what the signal caused, and replaces the watch's three-strikes end with a capped exponential backoff.

Verify with the converted reproductions and the new tests: a worktree with `{` in its `.ari/config.json`, and one whose `.git` link points nowhere, leave the runs `finished` with the other task integrated; a lease lock held by a live unrelated process and an `Exit` from integration each skip only their task, with one worker and with two; a SIGTERM during re-verification leaves the lease as it was and the next run integrates the task; a SIGINT to the whole process group records nothing and sends no run event; a watch over the broken worktree keeps running. The fake-clock watch tests show the 60, 120, 240 … 3600 second delays and an early pass on a state change.
