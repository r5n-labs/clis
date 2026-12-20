---
title: "Wait for the lease before killing a run in tests"
pack: "autonomous"
scope:
  - packages/ariadne/tests/cli/run-worktree-cleanup.test.ts
  - packages/ariadne/tests/cli/run-recovery.test.ts
  - packages/ariadne/tests/cli/run-isolation-recovery.test.ts
  - packages/ariadne/tests/cli/run-rerun-bound.test.ts
  - packages/ariadne/tests/cli/workers-takeover.test.ts
  - packages/ariadne/tests/cli/workers-crash.test.ts
  - packages/ariadne/tests/cli/run-turns.test.ts
  - packages/ariadne/tests/cli/run-cleanup-docs.test.ts
  - packages/ariadne/tests/helpers/**
  - packages/ariadne/docs/design.md
  - packages/ariadne/docs/reference.md
  - .ari/designs/wait-for-the-lease-before-killing-a-run.md
lock:
  - packages/ariadne/src/services/agent-process.ts
  - packages/ariadne/src/services/process-identity.ts
  - packages/ariadne/src/services/run-queue/hooks.ts
  - packages/ariadne/src/services/run-queue/recovery.ts
depends: []
criteria:
  - id: "AC-1"
    text: "killedRun() in tests/cli/run-worktree-cleanup.test.ts sends SIGKILL to the ari run --all that it started only after the lease of task a, as readLeaseFile shows it, records the agent group: agent.pid and agent.pgid equal the pid that the agent wrote to the leader marker, and agent.start is a non-empty string; it waits for that with waitFor (tests/helpers/workers.ts) over readLeaseFile (tests/helpers/run-queue.ts), directly or through one shared helper in tests/helpers built on them, polls that condition and never sleeps a fixed time, and when the record never appears the test fails with a message that names the lease of the task and its agent group; both tests of 'the clean-up of a deleted worktree whose agent group outlived a killed run' keep every assertion unchanged, expect(alive(leader)).toBe(true) after the kill included, and pass"
    checks: [cleanup]
  - id: "AC-2"
    text: "The race is proven before it is fixed, and .ari/designs/wait-for-the-lease-before-killing-a-run.md records the proof: on the code of this branch's base, a slow ps stand-in (a script that sleeps, then runs the real ps with the same arguments) placed first on the PATH of the spawned ari processes only, either through the subprocess env in a scratch copy of the test outside the repository or by prefixing PATH for a whole scratch bun test run, never by changing process.env.PATH inside a committed test, makes 'stops the proven group before the task starts afresh, so only one agent runs at a time' fail at expect(alive(leader)).toBe(false) in each of at least 3 runs, with the lease's agent null at the moment of the kill; the same run passes once killedRun waits as AC-1 says; the design gives the stand-in, its delay, the commands and the results, and confirms the diagnosis against services/agent-process.ts (runTrustedProcess computes { pgid, pid, start: startToken(child.pid) } after the spawn and only then calls onSpawn), services/process-identity.ts (psStartToken runs ps -o lstart= synchronously on macOS), services/run-queue/hooks.ts (onSpawn writes the agent into the lease) and services/run-queue/recovery.ts (agentFate returns 'none' for a lease without an agent, so recoverMissing removes the worktree and the task starts afresh while the old group runs); if the diagnosis is wrong, the design names the real cause, and when its fix lies outside this scope the work stops there for a person; nothing of the stand-in or of a scratch copy is committed"
    checks: [cleanup, stress]
  - id: "AC-3"
    text: "Every other test under packages/ariadne/tests that ends an ari run process (a run, a worker or a person's run) with SIGKILL, sent by the test or by its agent, and then asserts something that holds only when that task's lease recorded the agent group (an agent-stopped, agent-gone or pid-reused entry, a leftover outcome or a reason that names the group, the group dead or alive after the next run, or a lease text read while the process that records the group may still be writing it) sends that SIGKILL, or reads that lease text, only once the lease records the group with its pid, its pgid and a non-null start, as AC-1 does (an agent that kills its own run first waits in its script until the lease names its group); a test whose assertions hold either way but whose unrecorded agent would never be stopped (it waits for a file that the test never writes) waits the same way; the design lists every file and test checked, each with the assertion that the race can break or the reason it cannot, covering every hit of rg -n 'SIGKILL|kill -9' packages/ariadne/tests and every gitShim killOn and killAfter user, at least the tests named in this contract's body, and names the tests that stop a run only with a signal that ari handles (SIGINT, SIGTERM, SIGHUP) as unaffected, because that handler cannot run between the spawn and the synchronous lease write; each changed test file passes its check"
    checks: [recovery, isolation, bound, workers, turns]
  - id: "AC-4"
    text: "The change only adds waits and the documentation assertion of AC-5: no existing test is removed, skipped, marked todo, renamed or made conditional; no expect call is removed or given a looser matcher or expected value; no timeout, poll count or poll interval grows (RUN_TIMEOUT_MS, POLLS, WAIT_POLLS, POLL_MS, POLL_SECONDS, a test's own timeout, the --timeout of a check); no retry is added ({ retry } or --retry); no fixed sleep stands in for a condition; an existing helper in tests/helpers keeps its behaviour for its current callers, while new exports may be added; nothing under packages/ariadne/src changes, and the locked agent-process.ts, process-identity.ts, run-queue/hooks.ts and run-queue/recovery.ts stay byte for byte; every check of this contract passes"
    checks: [cleanup, recovery, isolation, bound, workers, turns, docs]
  - id: "AC-5"
    text: "docs/design.md (Unattended runs, where it says that after a crash the next run stops what it can prove it started) and docs/reference.md (How a lease moves on, where recovery at the start of a run settles the lease's agent group) each gain one sentence, because neither says it at the base of this branch, and no other sentence of either changes: a run that dies after it started an agent but before the lease recorded the agent's group (its pid, process group and start token) leaves a group that no lease names, so the next run, and a person's ari run that takes the worktree over, cannot prove that group, neither signals it nor reports it as agent-stopped, leftover or kept, and goes on with the task (resumed with the interrupted line, or started afresh when its worktree is gone) while that group may still run; each sentence matches what services/run-queue/recovery.ts and services/run-handshake.ts do; tests/cli/run-cleanup-docs.test.ts asserts both sentences and keeps every existing assertion, and the command drift test passes"
    checks: [docs]
  - id: "AC-6"
    text: "The fixed tests hold under stress, and the design records it: the check stress runs the describe 'the clean-up of a deleted worktree whose agent group outlived a killed run' 10 times in a row (--rerun-each 10) and passes; after the fix, every test that AC-1 or AC-3 changed passes once with a slow ps stand-in placed as in AC-2, with a delay of at least 0.5 seconds (the run may select those tests with -t, so that the stand-in does not slow the unrelated tests of a file); the design records each command, its delay, its pass and fail counts, its wall time and the 1-minute load average when it ran"
    checks: [stress, cleanup]
checks:
  cleanup:
    run: bun test packages/ariadne/tests/cli/run-worktree-cleanup.test.ts --timeout 30000
    expect: pass
    timeout: 600
  stress:
    run: bun test packages/ariadne/tests/cli/run-worktree-cleanup.test.ts -t 'outlived a killed run' --rerun-each 10 --timeout 30000
    expect: pass
    timeout: 900
  recovery:
    run: bun test packages/ariadne/tests/cli/run-recovery.test.ts --timeout 30000
    expect: pass
    timeout: 900
  isolation:
    run: bun test packages/ariadne/tests/cli/run-isolation-recovery.test.ts --timeout 30000
    expect: pass
    timeout: 600
  bound:
    run: bun test packages/ariadne/tests/cli/run-rerun-bound.test.ts --timeout 30000
    expect: pass
    timeout: 1200
  workers:
    run: bun test packages/ariadne/tests/cli/workers-takeover.test.ts packages/ariadne/tests/cli/workers-crash.test.ts --timeout 30000
    expect: pass
    timeout: 900
  turns:
    run: bun test packages/ariadne/tests/cli/run-turns.test.ts --timeout 30000
    expect: pass
    timeout: 600
  docs:
    run: bun test packages/ariadne/tests/cli/run-cleanup-docs.test.ts packages/ariadne/tests/cli/command-drift.test.ts --timeout 30000
    expect: pass
    timeout: 300
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
The macOS `Test` job of a release pull request (#194) failed once in `tests/cli/run-worktree-cleanup.test.ts`, test "the clean-up of a deleted worktree whose agent group outlived a killed run > stops the proven group before the task starts afresh, so only one agent runs at a time": `expect(alive(leader)).toBe(false)` received `true`. The other 3624 tests passed. The test came in with #189, so this is no regression of the release.

The lead's diagnosis, which the design must confirm or refute: `killedRun()` starts `ari run --all`, waits until the agent's shell has written `$$` to the `leader` marker, which is the agent's first action, and kills ari with SIGKILL. ari records the agent group in the lease only after the spawn: `runTrustedProcess` in `services/agent-process.ts` computes `{ pgid, pid, start: startToken(child.pid) }` and then calls `onSpawn`, which `services/run-queue/hooks.ts` turns into the lease write; on macOS `startToken` runs `ps -o lstart=` synchronously. A SIGKILL inside that window leaves a lease without an agent, recovery's `agentFate` returns `none`, the deleted worktree's lease is removed and the task starts afresh while the old leader lives. That is recovery's design (`stopProvenGroup` needs a start token), not a defect the test means to pin: the test pins that a group the lease recorded is stopped before the task starts again.

This task changes tests and documentation only. Each test that kills a run waits until the lease records the agent group (pid, pgid and a non-null start token) before the kill, through `waitFor` and `readLeaseFile` or one shared helper built on them, so it pins the guarantee it names instead of a SIGKILL at an arbitrary moment. No assertion is weakened, no timeout or poll budget grows, no retry is added and no product code changes. Closing the window in the product, for example by holding the agent until its group is recorded, is a follow-up that the lead reports to the owner; the docs gain one sentence in `docs/design.md` and one in `docs/reference.md` that say what happens to a group the lease never recorded, pinned in `tests/cli/run-cleanup-docs.test.ts`.

The sweep for the same race, as read when this contract was written (the design verifies each and may add or drop entries with its reasons):

- `run-worktree-cleanup.test.ts`: `killedRun()`, used by both tests of the describe (the second asserts `leftover` with `pgrep -l -g <leader>`).
- `run-recovery.test.ts`: `startedRun()` and `vanished()`. "refuses a second run and a person's run, then stops the agent of a killed run and resumes it" reads the lease text right after the marker while the run lives and later expects it unchanged, then expects `agent-stopped`; "commits a task that its agent finished after the run died, without a new turn" expects `agent-gone`; "leaves a group whose leader died but whose member lives, and goes on once it is empty" expects `leftover`; "does not settle a task whose agent died before finishing its turn, even when its checks already pass" expects the `agent-gone` entry with the group.
- `run-isolation-recovery.test.ts`: "recovery over a broken git link stops the live agent group it can prove, so no second agent starts beside it" expects `agent-stopped` and the leader dead.
- `run-rerun-bound.test.ts`: `vanishedRun()`, whose test "leaves a death unmarked when a Ctrl-C stops the run that is still recovering the task, so the next run counts it" expects `agent-gone`; "counts a run whose agent group outlived it, which recovery leaves leftover, and blocks the task after 2 turns", whose agent kills its own run with `kill -9` right after it starts a member, expects `leftover`.
- `workers-takeover.test.ts`: `orphanedAgent()` kills the supervisor and the worker after the agent's first marker; "stops the agent group that a dead run left before its own agent starts, and resumes with the interrupted line" expects the old group dead.
- `workers-crash.test.ts`: "makes its task skipped with its agent group stopped while the other task is integrated, and the next run resumes it" kills the worker after the agent's markers and waits for the group to exit; `crashedSupervisor()` leaves the worker alive, and "leaves its child working, refuses a person's run there, ..." reads the lease text while that worker may still be recording the group.
- `run-turns.test.ts`: "leaves an open launch after SIGKILL that the next run reports as interruptedLog" holds either way, but an unrecorded agent there is never stopped and waits for a release file that the test never writes.
- Read as unaffected: `run-notify.test.ts` (the agent runs `ari task g --block` before its marker, the record decides, and its hold is bounded), `workers-resume.test.ts` and the dying-agent and worker tests of `run-rerun-bound.test.ts` (both recovery marks count the same, and the agents exit or are bounded), `run-rerun-attempts.test.ts` and "settles a stage whose turn had ended without a new turn" (the kill comes from a check after the turn), the `gitShim` `killOn` and `killAfter` users (the kill comes from ari's own git calls after the turn), and every test that stops a run with SIGINT, SIGTERM or SIGHUP (`run-interrupt`, `workers-interrupt`, `interrupt*`, the watch tests and the signal tests of `run-rerun-bound`).

A reviewer verifies it with the checks (each changed file, the stress run of the killed-run describe 10 times, the documentation test and the command drift test), the locked product files, and the design, which records the reproduction with a slow `ps` stand-in on the code before the fix and after it, the sweep with each file and test checked, and the stress results with their load averages.
