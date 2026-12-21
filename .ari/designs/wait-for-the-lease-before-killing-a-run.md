# Wait for the lease before killing a run in tests

## Problem

The macOS `Test` job of release pull request #194 failed once in `tests/cli/run-worktree-cleanup.test.ts`, test "the clean-up of a deleted worktree whose agent group outlived a killed run > stops the proven group before the task starts afresh, so only one agent runs at a time": `expect(alive(leader)).toBe(false)` at line 242 received `true`. The other 3624 tests passed. The test came in with #189 and ships in ari 0.11.0, so the failure is no regression of the release.

The test means to pin one guarantee: a group that the lease recorded is stopped before the task starts afresh, so only one agent runs at a time. `killedRun()` sends SIGKILL to `ari run --all` as soon as the agent has written its `leader` marker, which is the agent's first action. ari records the agent's group in the lease only after the spawn, so the kill can land before that record exists. Recovery then has no group to prove and by design leaves it alone; the old leader keeps running beside the fresh agent, and the assertion fails. The test pins a SIGKILL at an arbitrary moment instead of the guarantee it names.

The same shape (an `ari run`, a worker or a person's run killed with SIGKILL as soon as an agent marker appears, followed by assertions that hold only when the lease recorded the group) recurs in other run-queue and worker tests. Each of them is flaky in the same way, and two of them leak an agent that waits for a file the test never writes.

## Context

The four product files the race runs through, read at the base of this branch (45132f9e), confirm the diagnosis:

- `services/agent-process.ts` `runTrustedProcess`: line 223 registers the interrupt handler, `spawnProcess` starts the agent with `detached: true`, so its pid is its process group, line 234 stores the child, lines 244 to 247 compute `{ pgid: child.pid, pid: child.pid, start: startToken(child.pid) }` and only line 255 calls `options.onSpawn?.(identity)`. Everything between the spawn and `onSpawn` is synchronous.
- `services/process-identity.ts`: `startToken` (line 16) tries `/proc/<pid>/stat`, which macOS lacks, and falls back to `psStartToken` (lines 68 to 82), a synchronous `Bun.spawnSync(["ps", "-o", "lstart=", "-p", pid])` with the process's own `PATH`. That call is the bulk of the window: tens of milliseconds idle, longer under load.
- `services/run-queue/hooks.ts` `leaseHooks` (lines 29 to 32): `onSpawn` writes `agent: { exited: false, pgid, pid, since, start }` into the lease with `updateLease`, an atomic write under the lease lock.
- `services/run-queue/recovery.ts`: `agentFate` (line 211) returns `none` for a lease whose `agent` is `null`; `recoverMissing` (line 97) then removes the deleted worktree's registration and the lease, so the task starts afresh while the old group runs; for a worktree that is there, `classify` (line 270) marks a `running` lease with an `active` record `interrupted` and resumes it with the interrupted line. `stopProvenGroup` signals only a group with a start token whose leader still has it, and `releasedAgent` and `agentFate` call it only for a recorded group.
- `services/run-handshake.ts` `takeoverResume` does the same for a person's `ari run` in the worktree: a `null` slot resumes a `running` lease with the interrupted line and signals nothing.

The tests already have the tools for the fix: `waitFor` in `tests/helpers/workers.ts` (50 ms polls, 600 polls) and `readLeaseFile` in `tests/helpers/run-queue.ts`, which parses `run/tasks/<id>.json`. Lease files are written atomically through `lease.ts` `storeLease` and `stableStringify` (sorted keys, two-space indent), so a read never sees half a lease.

`tests/helpers/cli.ts` `spawnAri` and `ari` build the child's environment from `cliEnv(repo)`, whose `PATH` is the shim directory followed by the test process's `PATH`; a `PATH` prefix on the whole `bun test` process therefore reaches every spawned ari and its `ps` calls.

The docs do not cover the window. `docs/design.md` (Unattended runs) says that after a crash "the next run stops what it can prove it started and leaves everything else alone, listing it under `kept` or `leftover`", which does not hold for a group the lease never recorded; `docs/reference.md` (How a lease moves on) says recovery settles "the agent group that the lease records" and that "no second agent starts beside it", without the case of a group it never recorded.

Committed knowledge consulted:

- the-queue-agent-s-leader-file: the leader file is rewritten by every turn, so each wait reads the leader that the killed turn wrote and compares the lease with that pid, never with a later turn's.
- to-kill-an-ari-run-between: kills that come from ari's own git calls after a turn (`gitShim` `killOn`, `killAfter`) happen long after the lease recorded the group, so this race does not touch them.
- ari-cannot-tell-who-sent-a: SIGINT, SIGTERM and SIGHUP reach ari's handler, which stops the group itself; only SIGKILL skips it, which is why only SIGKILL sites are swept.
- the-command-drift-test-reads-every: the new docs sentences name only `ari run`, a real command, in backticks.
- no-source-or-test-file-may: the changed test files stay far below 1000 lines (the largest, `run-rerun-bound.test.ts`, has 599).

## Options

1. **Tests wait until the lease records the group, then kill.** Every SIGKILL of a process that drives a task, sent while its agent runs, waits first until `readLeaseFile` shows the agent's pid and process group equal to the leader's pid and a non-empty start token, through one shared helper built on `waitFor` and `readLeaseFile`. An agent that kills its own run polls the lease in its script, bounded, before the kill. Cost: one poll per kill site (usually none, as the lease is written within milliseconds of the marker), and the shell wait reads the pretty-printed lease, which couples it to `stableStringify`'s layout; a layout change makes that wait fail loudly, never pass silently. The tests then pin exactly the guarantee they name.
2. **Close the window in the product.** Hold the agent until its group is recorded: spawn it behind a go signal (a pipe or a file it waits for, opened only after `onSpawn` returned), or record a provisional `spawning` slot before the spawn and the identity after it, with recovery taught to read a provisional slot. Cost: a change to the locked `agent-process.ts`, `hooks.ts` and `recovery.ts` and to how every agent process starts (presets, review agents and argus start through `runTrustedProcess` too), a new lease field that older ari versions must read, and new tests of its own. It is the real fix for a crash in that window, but it is a product decision outside this contract's scope, so it is a follow-up for the owner, and this task documents the window instead.
3. **Narrow the window**, for example a cheaper start token on macOS than spawning `ps`. Cost: a product change as well, and it narrows the window without closing it, so the tests would stay flaky under load.
4. **Make the failure rarer in the test**: a retry, a longer timeout, a fixed sleep before the kill, or skipping the test on macOS. Each weakens the test or hides the race and is forbidden by AC-4.
5. **Stop the run with a signal that ari handles** (SIGTERM or SIGINT). The handler stops the group itself and marks the lease `interrupted`, so recovery of an unwatched group, which these tests pin, would never run. Rejected.
6. **Write the agent slot into the lease from the test** before the kill (`writeLeaseFile`). That fakes the record instead of checking ari's own, so the tests would no longer pin that ari records the group. Rejected.

## Decision

Option 1. It fixes every flaky site without touching product code, keeps every assertion, and turns each test into a pin of the guarantee it names: a group that the lease recorded is stopped, kept `leftover` or reported before the task goes on. The product window stays open and is documented (option 2 is reported to the owner as a follow-up).

The change:

- A new helper module `tests/helpers/agent-group.ts`:
  - `waitForRecordedGroup(repo, id, leaderFile, drivers)` first waits until the leader file holds a pid (the agent writes it with `echo $$ >`, which can be seen empty for a moment), then `waitFor`s, over `readLeaseFile`, a lease whose `agent.pid` and `agent.pgid` equal that pid and whose `agent.start` is a non-empty string, with the message `the lease of task "<id>" to record the agent group <pid> with its pid, process group and start token`, and returns the pid, which the callers then kill, assert on or clean up. A lease file that does not exist yet counts as not recorded, so a missing lease also ends in that message. Each of the two waits has 200 polls of 50 ms (10 s), below `waitFor`'s default of 600 polls, so the message appears inside the default 30 s test timeout instead of Bun's generic timeout. When a wait fails, the helper sends SIGKILL to the `drivers` (the run, or the supervisor and then the worker, so nothing starts another agent) and then to the agent's group, and rethrows, so a failed wait leaves no process behind. It polls and never sleeps a fixed time.
  - `AWAIT_RECORDED_GROUP`, a shell fragment for an agent that kills its own run: it reads its lease (`LEASE`, `$(git rev-parse --path-format=absolute --git-common-dir)/ari/run/tasks/$id.json`, which `workers-takeover.test.ts` now imports instead of its own copy), polls with the existing `WAIT_POLLS` and `POLL_SECONDS` until the lease's `agent` object holds `"pid": $$`, `"pgid": $$` and a string `"start"`, and otherwise prints which lease and group it missed on stderr and exits 1 before the kill. Its poll counter is `lease_polls`, so it never overwrites a variable of the agent script it runs in, such as the turn number `n` of `run-rerun-bound.test.ts` `turnScript`.
- `run-worktree-cleanup.test.ts` `killedRun()` waits with `waitForRecordedGroup(repo, "a", marker("leader"), [child.pid])` after the marker and before `child.kill(SIGKILL)`, and uses the pid it returns as the leader (AC-1).
- The siblings (AC-3), each with the wait right before its kill or its read of the lease text:
  - `run-recovery.test.ts`: a new `recordedRun(id)` (`startedRun` plus the wait for `$id.leader`) replaces `startedRun` wherever the test then kills the run, and `vanished()` uses it.
  - `run-isolation-recovery.test.ts`: "recovery over a broken git link…" waits for `a.leader` before the kill.
  - `run-rerun-bound.test.ts`: `vanishedRun()` waits for `leader`; the agent of "counts a run whose agent group outlived it…" runs `AWAIT_RECORDED_GROUP` before `KILL_RUN`; the agent of "says on stderr when the clean-up of a Ctrl-C cannot record…" runs it before it breaks the lease, then writes a `broken` marker that `stoppedPerson` waits for before the SIGINT.
  - `workers-takeover.test.ts`: `orphanedAgent()` gives its agent a `s-task.leader` marker and waits for the record before it kills the supervisor and the worker.
  - `workers-crash.test.ts`: "makes its task skipped with its agent group stopped…" waits for `leader` before killing the worker; `releasedAgent()` writes `$id.leader` and `crashedSupervisor()` waits for the record of `s-task` before it kills the supervisor, so the lease text that the next test reads is final.
  - `run-turns.test.ts`: "leaves an open launch after SIGKILL…" gives task `a`'s agent an `a.leader` marker and waits for the record before the kill, so the next run stops that agent instead of leaving it to wait for a release file forever.
- The docs gain one sentence each (AC-5), in `docs/design.md` right after the sentence that ends "listing it under `kept` or `leftover`", and in `docs/reference.md` right after "so no second agent starts beside it", and `tests/cli/run-cleanup-docs.test.ts` gains one test that asserts both sentences. They name a resume with the interrupted line only for a `running` lease whose task is still active and not waiting for a person, because `classify` checks the record first: a task that the unrecorded group finished, blocked or left waiting meanwhile is committed or left `blocked` or `waiting`.

The sweep (AC-3), from `rg -n 'SIGKILL|kill -9' packages/ariadne/tests` and every `gitShim` `killOn` and `killAfter` user, with the assertion the race breaks or the reason it cannot:

| File | Test or helper | Verdict |
| --- | --- | --- |
| `run-worktree-cleanup.test.ts` | `killedRun()`: "stops the proven group…" | fix: `alive(leader)` false and `agent-stopped` need the record |
| `run-worktree-cleanup.test.ts` | `killedRun()`: "leaves the lease and the registration while a member…" | fix: `leftover` with `pgrep -l -g <leader>` needs the record |
| `run-recovery.test.ts` | "refuses a second run and a person's run, then stops the agent of a killed run and resumes it" | fix: the lease text read after the marker can change before line 112, and `agent-stopped` needs the record; when the race hits, the test fails at line 112 before it kills the run, so that run and its agent, which waits for `release`, stay alive after the test |
| `run-recovery.test.ts` | "adopts a task that a person's ari run drives…" | wait added for uniformity; holds either way: the test kills the group itself and both a `null` slot and an empty group resume with the interrupted line |
| `run-recovery.test.ts` | "adopts a task that another process took while the queue was busy…" | unaffected: no run is killed (`person` is a `sleep`) |
| `run-recovery.test.ts` | "commits a task that its agent finished after the run died…" | fix: `agent-gone` needs the record |
| `run-recovery.test.ts` | "leaves a group whose leader died but whose member lives…" | fix: `leftover` and exit code 1 need the record |
| `run-recovery.test.ts` | "never signals a pid that another process reuses" | wait added for uniformity; holds either way: the test kills the group and writes the agent slot itself |
| `run-recovery.test.ts` | `vanished()`: "does not settle a task whose agent died before finishing its turn…" | fix: the `agent-gone` entry needs the record |
| `run-recovery.test.ts` | `vanished()`: "reruns a vanished turn with the interrupted line when a person's ari run takes its worktree over" and "ends a vanished turn's task unavailable, then blocked…" | hold either way (the takeover and the queue resume a `null` slot and an empty group alike, and both marks count), fixed through the shared `vanished()` |
| `run-recovery.test.ts` | "settles a stage whose turn had ended…" and the `killOn` tests ("commits a done task…", "aborts ari's own rebase…", "cleans up a task whose commit…") | unaffected: the kill comes from a check or from ari's own git calls after the turn ended |
| `run-recovery.test.ts` | "stops the agent on SIGINT…" | unaffected: SIGINT reaches ari's handler, which cannot run between the spawn and the synchronous lease write and stops the group itself |
| `run-isolation-recovery.test.ts` | "recovery over a broken git link stops the live agent group it can prove…" | fix: `agent-stopped` and the dead leader need the record |
| `run-rerun-bound.test.ts` | `vanishedRun()`: "leaves a death unmarked when a Ctrl-C stops the run that is still recovering the task…" | fix: `["agent-gone"]` needs the record |
| `run-rerun-bound.test.ts` | `vanishedRun()`: "starts the count of ended runs again after a Ctrl-C…", "records a Ctrl-C of ari run --all --workers 2 that arrives while it starts the worker…", "records a person's Ctrl-C of ari run in the worktree of a running lease…" | hold either way (recovery's `interrupted` and `gone` marks both count towards `skippedRuns`, and the test kills the group), fixed through the shared `vanishedRun()` |
| `run-rerun-bound.test.ts` | "says on stderr when the clean-up of a Ctrl-C cannot record the interrupt in the task's lease" | fix, found by the stand-in sweep below: it sends no SIGKILL of its own, but it races the same window. The agent of the person's turn 2 breaks the lease right after its `started` marker; when that lands before the person's run recorded the group, `onSpawn`'s `updateLease` reads the broken lease and the run exits 1 with `a.json is not valid JSON` before the Ctrl-C, so `exitCode` is 1, not 130. The agent now runs `AWAIT_RECORDED_GROUP` before it breaks the lease and writes a `broken` marker after it, and `stoppedPerson` waits for that marker (a new optional `ready` argument whose default is the turn's `started` marker, so its other callers are unchanged) before the SIGINT, so the Ctrl-C still meets a broken lease |
| `run-rerun-bound.test.ts` | "counts a run whose agent group outlived it, which recovery leaves leftover…" | fix: its agent kills its own run with `kill -9`, and `leftover` needs the record, so the agent waits for it in its script |
| `run-rerun-bound.test.ts` | the three `DYING` tests, "resumes and integrates a task that the bound blocked…", "gives an agent that kills its worker on every turn…", "starts the count again after every turn that settles…", the `KILL_RUN` turns of the `SIGNALS` tests and of the `ALTERNATIONS` | unaffected: `drive.ts` counts recovery's `interrupted` and `gone` marks alike (`COUNTED_MARKS`), no assertion names an agent entry of a death, and the agents exit at once or sleep at most `OUTLIVE_SECONDS` |
| `run-rerun-bound.test.ts` | every SIGINT, SIGTERM and plain `kill` (`STOP_RUN`, `kill $PPID`) | unaffected: a handled signal |
| `run-rerun-attempts.test.ts` | `killingCheck()` and the `killAfter: "*write-tree*"` test | unaffected: the kill comes after the turn ended |
| `run-resume-setup.test.ts` | the `killOn: "*' worktree remove '*"` test | unaffected: the kill comes during integration |
| `workers-takeover.test.ts` | `orphanedAgent()`: "stops the agent group that a dead run left before its own agent starts…" | fix: the old leader and member must be dead, which needs the record |
| `workers-takeover.test.ts` | `orphanedAgent()`: "refuses --task with another task…" and "writes itself into a dead run's lease…" | hold either way (the refusal reads the lease's task, the agent's wait is bounded, and a takeover resumes a `null` slot and an empty group alike), fixed through the shared helper |
| `workers-takeover.test.ts` | "refuses while a run owns the lease that its recovery took from a dead run" | unaffected: no SIGKILL; the lease text read is task `w`'s, whose agent is not running |
| `workers-crash.test.ts` | "makes its task skipped with its agent group stopped…" | fix: the supervisor stops the group only when it is recorded; otherwise nothing stops it, and its background `sleep 60` outlives the test's 30 s wait for the group to exit |
| `workers-crash.test.ts` | `crashedSupervisor()`: "leaves its child working, refuses a person's run there…" | fix: the lease text read after the crash can change when the live worker records the group |
| `workers-crash.test.ts` | `crashedSupervisor()`: "is adopted by a run with one worker…" | holds either way (adoption needs only the live worker), fixed through the shared helper |
| `workers-resume.test.ts` | the four `KILL_WORKER` tests | unaffected: the agent exits right after the kill, and the task's record (or a recovery error, or the missing worktree) decides the outcome; an empty group and a `null` slot settle alike |
| `run-turns.test.ts` | "leaves an open launch after SIGKILL that the next run reports as interruptedLog" | fix: the assertions hold either way, but an unrecorded agent is never stopped and waits for a release file that the test never writes |
| `run-notify.test.ts` | "announces a task that the recovery at run start finds blocked" | unaffected: the agent blocks the task before its marker, so the record decides `blocked` either way, and its hold is bounded by `AGENT_POLLS` |
| `doctor.test.ts`, `doctor-run.test.ts`, `review.test.ts`, `hook-expiry.test.ts` | their SIGKILLs | unaffected: they kill `ari done`, `ari review`, a hook, a detached reviewer process or clean up after a test, never a process that drives a task with a lease |
| `run-resume-docs.test.ts`, `run-rerun-docs.test.ts` | "a child dies (SIGKILL, a crash)" | unaffected: documentation text |
| `helpers/run-queue.ts`, `helpers/run-ledger.ts` | `gitShim` `killRun`, `stopHolder` | unaffected: the shim kills from ari's git calls after a turn, `stopHolder` kills a lock holder |
| `run-interrupt`, `workers-interrupt`, `interrupt*`, the watch tests | SIGINT, SIGTERM, SIGHUP | unaffected: ari handles these, and its handler cannot run between the spawn and the synchronous lease write |

The proof of the race (AC-2), run on the base code before any test changed:

- Stand-in: `slow-ps/ps` in a scratch directory outside the repository, `sleep "${SLOW_PS_SECONDS:-1}"; exec /bin/ps "$@"`, placed first on the `PATH` of a whole scratch `bun test` run, which `cliEnv` passes to every spawned ari. Nothing of it is committed.
- Window without the stand-in, measured in a scratch copy of the test that polls the lease every millisecond after the marker: 5 of 5 runs found the agent already recorded when the test saw the marker (0.1 to 0.2 ms later), at a 1-minute load of 6.8. With the stand-in at 1 s, 3 of 3 runs found the agent `null` at the marker and recorded 957 to 1014 ms later: the stand-in reaches the spawned ari and widens exactly this window.
- `PATH=<scratch>/slow-ps:$PATH SLOW_PS_SECONDS=1 bun test <scratch copy of the describe> -t 'stops the proven group' --rerun-each 3 --timeout 30000` (load 6.96): 0 pass, 3 fail, each at `expect(alive(leader)).toBe(false)` with `Received: true`; the copy logged `agentAtKill=null agentAfterKill=null`, the next run's `recovered` held only `lock` (no `agent-stopped`), and the task was `integrated` after a second agent turn while the first leader lived.
- The same copy with the kill waiting for the record as in AC-1 (`PROOF_WAIT_FOR_LEASE=1`): 3 pass, 0 fail (load 5.82, 27.5 s); the lease's agent at the kill was `{ pid, pgid: pid, start: "Mon Dec 21 00:57:45 2026", … }`, and the next run reported `agent-stopped` with the leader dead.
- The committed test itself, with the same stand-in: `PATH=<scratch>/slow-ps:$PATH SLOW_PS_SECONDS=1 bun test packages/ariadne/tests/cli/run-worktree-cleanup.test.ts -t 'outlived a killed run' --rerun-each 3 --timeout 30000` (load 5.63, 36.2 s): 0 pass, 6 fail; "stops the proven group…" failed 3 times at line 242 (`alive(leader)`), and "leaves the lease and the registration…" 3 times at line 265 (`leftover`).

## Acceptance criteria

- AC-1: `killedRun()` sends SIGKILL only after `waitForRecordedGroup` saw the lease of task `a` record the leader's pid as `agent.pid` and `agent.pgid` with a non-empty `agent.start`, through `waitFor` over `readLeaseFile`, never a fixed sleep, failing with a message that names the task's lease and the group; both tests of the describe keep every assertion and pass.
- AC-2: the race is proven on the base code with the slow `ps` stand-in (3 of 3 runs fail at `alive(leader)` with the lease's agent `null` at the kill, and pass once the kill waits), the diagnosis is confirmed against the four product files, and nothing of the stand-in or the scratch copy is committed.
- AC-3: every other SIGKILL site whose assertions need the record, or whose unrecorded agent would never stop, waits the same way (an agent that kills its own run waits in its script), so does the one test whose agent breaks the lease inside the same window, and the sweep table above names every file and test checked with its reason.
- AC-4: the change only adds waits and the documentation test: no test removed, skipped or renamed, no assertion loosened, no timeout, poll count or interval raised, no retry, no fixed sleep, no change under `src`, the four locked files byte for byte, and every check passes.
- AC-5: `docs/design.md` and `docs/reference.md` each gain one sentence about a group that no lease names, matching `recovery.ts` and `run-handshake.ts`, pinned by a new test in `run-cleanup-docs.test.ts`, with the command drift test passing.
- AC-6: the stress check runs the killed-run describe 10 times in a row and passes, every changed test passes once with the slow `ps` stand-in at 0.5 s or more, and the design records each command, delay, pass and fail count, wall time and 1-minute load.

## Scope

Changed, all inside the contract's scope:

- `packages/ariadne/tests/helpers/agent-group.ts` (new): the shared wait.
- `packages/ariadne/tests/cli/run-worktree-cleanup.test.ts`, `run-recovery.test.ts`, `run-isolation-recovery.test.ts`, `run-rerun-bound.test.ts`, `workers-takeover.test.ts`, `workers-crash.test.ts`, `run-turns.test.ts`: the waits, the leader markers that three agents gain so the wait knows their group, and in `run-rerun-bound.test.ts` the `broken` marker with `stoppedPerson`'s optional `ready` argument.
- `packages/ariadne/tests/cli/run-cleanup-docs.test.ts`: one test for the two sentences.
- `packages/ariadne/docs/design.md` and `packages/ariadne/docs/reference.md`: one sentence each.
- This design.

Left alone: everything under `packages/ariadne/src` (the four locked files among it), every existing helper's behaviour (`waitFor`, `readLeaseFile`, `queueAgent`, `workersAgent` and the rest only gain a new sibling module), and the tests the sweep found unaffected.

## Risks and open questions

- The product window stays open: a real crash (SIGKILL, a memory limit) between the spawn and the lease write leaves a group that no lease names, which the next run neither stops nor reports, while it starts the task again beside it. The new docs sentences say so. Closing it (option 2) is a follow-up that the lead reports to the owner.
- `AWAIT_RECORDED_GROUP` reads the lease's pretty-printed layout. If `stableStringify` ever changes it, the wait times out after `WAIT_POLLS` polls, prints the lease and group it missed and exits 1 before the kill, so that test fails visibly rather than passing.
- A slow `ps` also slows every recovery and takeover (each `groupState` and `ownerAlive` call spawns `ps`), so stand-in runs take longer; a test that times out under the stand-in is reported as a timeout, not as the race.
- The waits add no time to a normal run: the record is usually written before the test even sees the marker.

## Evidence

The proof of AC-2 is recorded under Decision. Every run below used the stand-in of the proof (`slow-ps/ps`, `sleep "$SLOW_PS_SECONDS"; exec /bin/ps "$@"`) placed first on the `PATH` of the whole scratch `bun test` run, or no stand-in where the delay says none, from the worktree root, one command after another on a shared machine. The load is the 1-minute load average when the command started.

### The candidate files on the base code, with the stand-in at 0.5 s

`SLOW_PS_SECONDS=0.5 PATH=<scratch>/slow-ps:$PATH bun test packages/ariadne/tests/cli/<file> --timeout 30000`, one file at a time, before any test changed. It checks the sweep table against what actually fails when the window is wide:

| File | Load | Wall time | Pass | Fail | Failed tests |
| --- | --- | --- | --- | --- | --- |
| `run-recovery.test.ts` | 6.79 | 78 s | 12 | 4 | "refuses a second run…" (line 112, the lease text), "commits a task that its agent finished…" (line 242, `agent-gone`), "leaves a group whose leader died…" (line 261, exit code 1 for `leftover`), "does not settle a task whose agent died…" (line 307, `agent-gone`) |
| `run-isolation-recovery.test.ts` | 7.08 | 70 s | 14 | 1 | "recovery over a broken git link…" (line 194, `agent-stopped`) |
| `run-rerun-bound.test.ts` | 7.35 | 149 s | 17 | 3 | "counts a run whose agent group outlived it…" (line 258, the outcomes), "leaves a death unmarked…" (line 442, `["agent-gone"]`), "says on stderr when the clean-up of a Ctrl-C cannot record…" (line 458, exit 1 for 130) |
| `workers-takeover.test.ts` | 5.86 | 23 s | 3 | 1 | "stops the agent group that a dead run left…" (line 157, `old-alive`) |
| `workers-crash.test.ts` | 5.23 | 50 s | 1 | 2 | "makes its task skipped with its agent group stopped…" (line 99, `timed out waiting for the agent group of k-task to exit`), "leaves its child working, refuses a person's run there…" (line 132, the lease text) |
| `run-turns.test.ts` | 4.32 | 25 s | 8 | 0 | none, but its unrecorded agent was left waiting for `release` after the test |
| `run-notify.test.ts` | 5.18 | 18 s | 5 | 0 | none |
| `workers-resume.test.ts` | 5.62 | 40 s | 7 | 0 | none |
| `run-rerun-attempts.test.ts` | 6.02 | 16 s | 3 | 0 | none |

Every failure is a row marked fix in the sweep table, and every row marked unaffected or "holds either way" passed. The only test the static reading missed is the broken-lease test of `run-rerun-bound.test.ts`, now in the table. Reproduced alone in a scratch copy that prints the person's run's output, it exited 1 with `<lease> is not valid JSON` from the lease write after the spawn, with the stand-in at 0.5 s, and passed 5 of 5 times without the stand-in (load 5.67). The failed `run-recovery.test.ts` and `run-turns.test.ts` runs left an `ari run --all` and two agents behind, as the table predicts; they were killed by hand after the sweep.

### After the fix, without the stand-in

| Command | Load | Wall time | Pass | Fail |
| --- | --- | --- | --- | --- |
| `bun test packages/ariadne/tests/cli/run-worktree-cleanup.test.ts -t 'outlived a killed run' --rerun-each 10 --timeout 30000` (the stress check) | 5.13 | 62 s | 20 | 0 |
| `bun test packages/ariadne/tests/cli/run-cleanup-docs.test.ts packages/ariadne/tests/cli/command-drift.test.ts --timeout 30000` | 4.55 | 1 s | 16 | 0 |
| `bun test packages/ariadne/tests/cli/run-worktree-cleanup.test.ts --timeout 30000` | 4.35 | 20 s | 6 | 0 |
| `bun test packages/ariadne/tests/cli/run-recovery.test.ts --timeout 30000` | 4.28 | 47 s | 16 | 0 |
| `bun test packages/ariadne/tests/cli/run-isolation-recovery.test.ts --timeout 30000` | 4.35 | 48 s | 15 | 0 |
| `bun test packages/ariadne/tests/cli/run-rerun-bound.test.ts --timeout 30000` | 3.96 | 75 s | 20 | 0 |
| `bun test packages/ariadne/tests/cli/workers-takeover.test.ts packages/ariadne/tests/cli/workers-crash.test.ts --timeout 30000` | 5.15 | 24 s | 7 | 0 |
| `bun test packages/ariadne/tests/cli/run-turns.test.ts --timeout 30000` | 5.07 | 19 s | 8 | 0 |

### After the fix, with the stand-in

| Command | Delay | Load | Wall time | Pass | Fail |
| --- | --- | --- | --- | --- | --- |
| `bun test packages/ariadne/tests/cli/run-worktree-cleanup.test.ts -t 'outlived a killed run' --rerun-each 3 --timeout 30000` | 1 s | 5.08 | 53 s | 6 | 0 |
| `bun test packages/ariadne/tests/cli/run-worktree-cleanup.test.ts -t 'outlived a killed run' --timeout 30000` | 0.5 s | 4.05 | 12 s | 2 | 0 |
| `bun test packages/ariadne/tests/cli/run-recovery.test.ts --timeout 30000` | 0.5 s | 4.29 | 86 s | 16 | 0 |
| `bun test packages/ariadne/tests/cli/run-isolation-recovery.test.ts -t 'recovery over a broken git link' --timeout 30000` | 0.5 s | 5.22 | 7 s | 1 | 0 |
| `bun test packages/ariadne/tests/cli/run-rerun-bound.test.ts --timeout 30000` | 0.5 s | 5.61 | 150 s | 20 | 0 |
| `bun test packages/ariadne/tests/cli/workers-takeover.test.ts packages/ariadne/tests/cli/workers-crash.test.ts --timeout 30000` | 0.5 s | 4.94 | 52 s | 7 | 0 |
| `bun test packages/ariadne/tests/cli/run-turns.test.ts -t 'leaves an open launch after SIGKILL' --timeout 30000` | 0.5 s | 5.72 | 8 s | 1 | 0 |

Every test that AC-1 or AC-3 changed passed with the stand-in, and no agent, run or `sleep` of these runs was left afterwards. The shell fragment `AWAIT_RECORDED_GROUP` was also checked on its own against leases written with `stableStringify`: it went on at once for a recorded group, and printed its message and exited 1 after its `WAIT_POLLS` polls for a `null` start, a `null` agent and another group's pid.

### After the review stage's fixes

The review found that a failed wait left the run and its agent alive, that the helper's message could not appear inside a default 30 s test, that a missing lease would throw instead of ending in that message, that the shell counter `n` could overwrite the turn number of an agent script, and that the docs sentences named a resume with the interrupted line for every `running` lease. The helper and the sentences changed as Decision now says; the callers pass their drivers and use the returned pid, `stoppedPerson` names the file it waits for, and no assertion, timeout or poll budget grew.

A failing `ps` stand-in (`failing-ps/ps`: it exits 1 when the `-p` pid names an `sh` or `bash` process, so the agent's start token stays `null`, and runs the real `ps` otherwise), first on the `PATH` of the scratch `bun test` run, checks the failure path. Each selected test failed with the helper's message, and afterwards `ps` showed no run, worker, agent or `sleep` of these tests:

| Command | Load | Time to the failure |
| --- | --- | --- |
| `bun test packages/ariadne/tests/cli/run-worktree-cleanup.test.ts -t 'stops the proven group' --timeout 30000` | 11.18 | 12.0 s |
| `bun test packages/ariadne/tests/cli/run-recovery.test.ts -t 'commits a task that its agent finished after the run died' --timeout 30000` | 10.39 | 11.7 s |
| `bun test packages/ariadne/tests/cli/run-turns.test.ts -t 'leaves an open launch after SIGKILL' --timeout 30000` | 10.39 | 11.7 s |
| `bun test packages/ariadne/tests/cli/workers-crash.test.ts packages/ariadne/tests/cli/workers-takeover.test.ts -t '<the three tests that kill a supervisor or a worker>' --timeout 30000` | 9.09 | 11.8 s, 12.0 s and 11.9 s |

The runs of AC-6 again, after the fixes, one after another:

| Command | Delay | Load | Wall time | Pass | Fail |
| --- | --- | --- | --- | --- | --- |
| `bun test packages/ariadne/tests/cli/run-worktree-cleanup.test.ts -t 'outlived a killed run' --rerun-each 10 --timeout 30000` (the stress check) | none | 6.29 | 64 s | 20 | 0 |
| `bun test packages/ariadne/tests/cli/run-worktree-cleanup.test.ts -t 'outlived a killed run' --timeout 30000` | 0.5 s | 6.54 | 12 s | 2 | 0 |
| `bun test packages/ariadne/tests/cli/run-recovery.test.ts --timeout 30000` | 0.5 s | 6.22 | 86 s | 16 | 0 |
| `bun test packages/ariadne/tests/cli/run-isolation-recovery.test.ts -t 'recovery over a broken git link' --timeout 30000` | 0.5 s | 5.79 | 7 s | 1 | 0 |
| `bun test packages/ariadne/tests/cli/run-rerun-bound.test.ts --timeout 30000` | 0.5 s | 5.57 | 151 s | 20 | 0 |
| `bun test packages/ariadne/tests/cli/workers-takeover.test.ts packages/ariadne/tests/cli/workers-crash.test.ts --timeout 30000` | 0.5 s | 4.71 | 52 s | 7 | 0 |
| `bun test packages/ariadne/tests/cli/run-turns.test.ts -t 'leaves an open launch after SIGKILL' --timeout 30000` | 0.5 s | 6.82 | 9 s | 1 | 0 |
| `bun test packages/ariadne/tests/cli/run-worktree-cleanup.test.ts -t 'outlived a killed run' --rerun-each 3 --timeout 30000` | 1 s | 6.63 | 53 s | 6 | 0 |
