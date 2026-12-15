# Keep the run going when one task breaks

## Problem
<!--
What is wrong or missing, for whom, and what happens today.
-->
The reference promises: "A failing git command inside one task worktree (`RunGitFailed`) or a task record there that cannot be read stops only that task". Today several paths turn one task's expected error into a failed run, and a watch that sees three failed runs gives up.

**One broken worktree fails every run (F3).**
- `queue.ts` `listings` calls `listTasks(lease.worktree, readConfig(lease.worktree))` for every lease without a guard.
- `finish` turns the error into `queue.ended`.
- So a task worktree whose `.ari/config.json` does not parse makes every later run `failed`, even while other tasks are integrated in the same run.
- The broken-config-state reproduction shows this: run 2 is `failed` with exit 1 while `b` is integrated.

**Three failed passes end the watch.**
- `run-watch/loop.ts` ends `--watch` after `FAILED_PASSES_LIMIT = 3` failed passes in a row.
- The watch-broken reproduction exits 1 with "3 passes in a row failed".

**Unguarded per-task errors fail the run.** The run is also failed by an `Exit` that escapes from:
- `startNew`'s `writeLease`, or `driveLease`'s `claimLease`, when a lease lock is held by a live process that is not ari (`record-lock.ts` judges liveness by pid only, so a reused pid keeps a stale lock alive until its 10 second timeout);
- `runLoop`'s `patch` after the agent ran, when the lease disappeared;
- `integrateLease`'s `showTask`, `integrateTask`'s `readRecord`, and `revisionOrFail`'s untagged `Exit`, which `gitFailureAsStep` rethrows;
- recovery of a `creating` lease or of a lease whose worktree is gone, and `recoverOne`'s `ownLease` when the lease lock cannot be taken;
- `settleRecovered`'s clean-up;
- `workerFailure`'s `frozenInputsChanged`.

All of these reach `runQueue`'s catch. The existing test "skips only the task whose worktree record cannot be read" passes because recovery's own catch fires first; nothing pins the start, resume and integrate paths.

**Plain errors from git in a task worktree.** `revision` and `ancestor` (`run-queue/git.ts`) allow exit codes 0 and 1 and throw a plain `Error` on anything else, and `recovery.ts` `rebaseInProgress` calls `repo.gitPath`, which does the same. A task worktree whose `.git` link names an administrative directory that is gone (pruned by ari 0.10's own `git worktree prune`, or by `git gc`) makes `git rev-parse --git-path rebase-merge` exit 128. Recovery catches only `Exit`, so run 2 ends `failed` ("not a git repository") and the other task never runs. The watch signature's `revision(worktree, "HEAD")` throws the same error and ends the watch.

**A signal records a false failure (F4).**
- `runner.ts` `runCommand` registers `onInterrupt(killGroup)`. A SIGTERM during the supervisor's re-verification of a rebased task kills the check, and `runCommand` returns that as an ordinary failed check.
- `integrateTask` turns it into a `verify` step failure, and `integrationFailure` writes `commit`, `tip` and a reason that says "killed by a signal".
- `candidates.ts` `integrationDue` then never retries a `verify` step until the tip or the task branch moves. The task is stuck in `integration`.
- This contradicts the design's "no record changes, and the next run resumes each task". The interrupt-verify reproduction shows it.

**A terminal's Ctrl-C reaches ari's git children.** Ctrl-C and SIGHUP go to the whole foreground process group. Agents, checks, `run.setup` and the notifier are started detached, but `repo.runGit` is not, so ari's own git children die with the signal. Their plain errors reach `runQueue`'s catch, which marks `queue.current` `unavailable`, and `finish`, which reports the run `failed` and sends a run event for an interrupted run. A killed `git worktree add` becomes a `RunGitFailed` that `startNew` turns into a removed lease and a bare skip, leaving a worktree directory that later runs refuse ("already exists and no run lease names it"). The window is wide whenever the interrupt clean-up is slow, as with `--workers`, where `pool.stop()` waits up to 15 seconds.

## Context
<!--
What already exists that this design has to respect.
List the committed knowledge entries you consulted by id, one per line: - <id>: why it matters (find them with ari memory --search <words>). Never cite a local: entry or copy its text; designs are committed.
-->
**What the earlier task of this area provides.** It is a dependency. It makes a `skipped` lease resume once its cause is fixed, bounds paid retries with `skippedRuns`, makes the watch's `didWork` ignore skipped tasks, and ends every skipped reason with the worktree. Turning a task error into `skipped` is therefore no longer a dead end, which is what makes a per-task boundary safe.

**Where tasks start.**
- The one-worker loop (`queue.ts` `work`) runs `await next.start()`.
- The supervisor (`run-workers.ts`) runs `candidate.start()` in `startOne`, and in `childExited` takes the lease back with `ownLease` and settles it with `settleChild` (`settleRun`, `workerFailure` or `crashed`).
- `runQueue`'s catch makes any error the run's end and marks `queue.current` `unavailable`. The package rule says only errors that are not `Exit`s must end as `RunFailed`.

**Git in the run queue.** `taskGit` tags failures `RunGitFailed`; `revision` and `ancestor` are documented exceptions. `repo.gitPath(root, relative, run)` takes a `GitRunner`. No registered interrupt clean-up calls `run-queue/git.ts`: `base-worktree.ts` removes its worktree with `Bun.spawnSync`, the queue's clean-up only reads the lease, stops a proven group, saves the report and releases the lock, and `pool.stop()` only signals workers.

**Interrupts.**
- `services/interrupts.ts` runs the registered clean-ups once, then calls `process.exit` with 130, 143 or 129, after any asynchronous clean-up settles.
- `agent-process.ts` `runTrustedProcess` (line 269) and `run-workers.ts` `halted()` already park with `await new Promise<never>(() => undefined)` once `isInterrupted()`.
- `runLimited` (`run-queue/git.ts`, used for `run.setup` and `git commit`) SIGKILLs its group on an interrupt.
- Workers are not detached, so a group signal reaches them too; each stops its own detached agent group.

**Watch.**
- `loop.ts` `settle` classifies each pass:
  - `ran`, which resets `failed`;
  - `stopped` and `refused`, which end the watch;
  - `retry`, for refusals with a retried tag: wait one interval;
  - `failed`, for a `failed` report or no report: wait one interval and count.
- `nextCause` compares the signature with `state.baseline`.
- The tests drive it through `tests/helpers/run-watch.ts` `fakeWatch` with a fake clock. `tests/services/run-watch-refusals.test.ts` pins the three-strikes end, and this task changes that test.

**Committed knowledge consulted:**
- `ari-covers-the-run-loop-task`: the watch stays a foreground process and adds no daemon. A backoff inside `--watch` keeps that.
- `a-test-that-fails-once-on`: the interrupt tests wait on marker files written by the check, the setup or the git shim, not on time, so the signal lands where the test means it to.
- `no-source-or-test-file-may`: the boundary goes in its own module, because `drive.ts` is close to 500 lines.
- `spend-agents-last-run-bun-check`: each reproduction becomes a regression test that fails on `develop`.

## Options
<!--
Two or more ways to solve the problem, each with what it costs.
-->
**Isolation.**
- **A. Guard each call site that can throw.** Catch around `showTask` in `driveLease` and `integrateLease`, `readRecord`, `verify`, `claimLease`, `writeLease` and so on. It costs a dozen try/catch blocks, and the next new call site reopens the hole.
- **B. One per-task boundary around every task entry point**, plus explicit guards where an error must not even reach that boundary: `listings`, recovery and the watch signature, which run outside any task start, and the git queries, which must raise an `Exit` for the boundary to catch. It costs one small module, three call sites and one wrapper change, and it covers future code by construction.

**Interrupt.**
- **A. Check `isInterrupted()` in `integrateTask` only.** That fixes verify, but not a killed `run.setup`, a killed `git commit`, or ari's own git children killed by a terminal's Ctrl-C.
- **B. Park in every primitive that a signal can kill, and in every failure-recording path.** The primitives are `runCommand`, `runLimited` and `run-queue/git.ts` `git` (which every run-queue git call goes through). The recording paths are `integrationFailure`, `discard`, `loopFailure`, `workerFailure`, `unavailable`, the boundary, `runQueue`'s catch and `finish`. Nothing the signal caused is then recorded. `repo.runGit` stays as it is, because it is shared with commands that have their own clean-ups.
- **C. Make `record` and `patch` no-ops after a signal.** The code would go on running, removing worktrees and moving the branch, after the signal. That is unsafe.

**Watch.**
- **A. Raise the limit.** It only delays the end.
- **B. A capped exponential backoff with an early pass when the state changes.** The watch never gives up on a transient failure and does not hammer a persistent one.
- **C. End only on a specific tag list.** It needs a classification of every failure cause that a failed report can carry.

## Decision
<!--
The option you chose, and why it beats the others.
-->
I choose **B** for all three: one boundary with `RunGitFailed` queries, parking in every killed primitive and recorder, and backoff. Each is the smallest change that holds by construction instead of by enumerating call sites.

### Per-task boundary
A new module `run-queue/boundary.ts` exports `withinTask(queue, id, step: () => Promise<void>): Promise<void>`:

```ts
try { await step(); }
catch (error) {
  if (!(error instanceof Exit)) throw error;
  await haltIfInterrupted();
  skipAfterError(queue, id, error);
}
```

`skipAfterError` does the following:
1. Adds `id` to `queue.picked` and clears `queue.current` when it is `id`.
2. Writes `{ state: "skipped", reason: <reasonOf(error) and the worktree, as the earlier task words it>, action: null, agent: <unchanged> }` through `updateLease` and records `entryOf` with `stageOf`.
3. When the lease is missing, or reading or writing it throws an `Exit` (for example, its lock is still held), records the bare `skipped` entry with `reasonOf(error)` through the same `bare` helper that `drive.ts` already uses (exported).

It is used at:
- `queue.ts` `work`, for `next.start()`;
- `run-workers.ts` `startOne`, for both `candidate.start()` calls;
- `run-workers.ts` `childExited`, around `ownLease` and `settleChild` (everything after `pool.running.delete`).

An error that is not an `Exit` is rethrown and still ends the run as `RunFailed` in `runQueue`.

### Git queries in task worktrees
- `run-queue/git.ts` `revision` and `ancestor` keep their allowed exit codes (0 and 1), but wrap any other failure in `gitFailure` (`RunGitFailed`), as `taskGit` does. This applies to every caller; a failure in the launch checkout still ends the run, at the next `currentTip`, which runs outside the boundary.
- `recovery.ts` `rebaseInProgress` calls `gitPath(worktree, name, (cwd, args) => taskGit(cwd, args))`.
- `candidates.ts` `integrationDue` treats an `Exit` as due, so the boundary records the cause on the lease instead of the lease waiting silently; `goesOn` already treats an `Exit` as "not yet".
- `run-watch/signature.ts` reads each per-worktree query through a helper that returns `unreadable` for an `Exit`, so the line still changes when the worktree is repaired and the watch never ends on it.
- `packages/ariadne/AGENTS.md`: the exception "(except the `revision` and `ancestor` queries)" becomes "(`revision` and `ancestor` raise it too, for exit codes other than 0 and 1)".

### Guards outside task starts
- **`listings`.** The per-worktree read moves into `listedDrafts(queue, worktree)`. It returns `[]` and pushes one warning, `the drafts of the task worktree <wt> are left out: <reason>`, when `readConfig` or `listTasks` throws an `Exit`.
- **`adoption.ts` `recoverOne`.** One try/catch around `ownLease` and `settleRecovered`. On an `Exit` it keeps the lease's worktree with `reasonOf(error)` and goes on; when the lease lock cannot be taken it cannot write the lease, and the kept entry keeps the task out of the candidates for that run.
- **`recovery.ts` `recoverLease`.** One try/catch around the whole body, so the missing-worktree path, the `creating` path and `recoverWorktree` all end as `skipped` plus `keep(context, worktree, reason)` on an `Exit`.
- **`adoption.ts` `settleRecovered`.** It wraps `cleanUpIntegrated` the same way, keeping the worktree with the reason.
- **`workerFailure`.** It treats an `Exit` from `frozenInputsChanged` as "not changed".

### Interrupts
`interrupts.ts` gains:

```ts
export async function haltIfInterrupted(): Promise<void> {
  if (isInterrupted()) await new Promise<never>(() => undefined);
}
```

`agent-process.ts` and `run-workers.ts` `halted()` use it instead of their own copies.

It is called:
- in `runner.ts` `runCommand`, after `outcomeOf` resolves and before the outcome is returned;
- in `run-queue/git.ts` `runLimited`, after the child exits;
- in `run-queue/git.ts` `git`, in a `finally` around `runGit`, so that once a signal was handled no run-queue git call returns or throws (this also covers `taskGit`, `revision`, `ancestor`, `moveRef` and `deleteRef`, and a killed `git worktree add` never reaches `startNew`'s catch);
- at the top of `integrationFailure`, `discard`, `loopFailure`, `workerFailure`, `unavailable`, the earlier task's `skipLoop`, the boundary, `runQueue`'s catch and `finish`.

`run-notify/notifier.ts` `flush` sends nothing once `isInterrupted()`; `runTrustedProcess` already parks after a send that the signal ended.

After a signal the process therefore waits for the interrupt handler's `process.exit`, and the lease keeps what it had before the signal. In the interrupt-verify case that is `integration`, step `verify`, reason `null`, and `commit` still the pre-rebase commit. On the next run, `integrationDue` sees that the rebased head differs from `commit` and integrates the task again, and the earlier task's `reverify` makes it verify again.

### Watch backoff
In `run-watch/loop.ts`:
- `FAILED_PASSES_LIMIT` goes away, and `WATCH_BACKOFF_CAP_SECONDS = 3600` comes in.
- A `failed` verdict:
  - increments `state.failed`;
  - computes `delay = Math.min(interval * 2 ** (state.failed - 1), WATCH_BACKOFF_CAP_SECONDS)`;
  - logs `<cause>; trying again in <delay>s` once per distinct line;
  - sets `state.retryAt = now + delay` and `state.baseline` to the signature after the pass.
- `nextCause` returns `STATE_CHANGED` when the signature moved, `TRYING_AGAIN` once `retryAt` has passed, and the unavailable retry as before. The loop idles in steps of the interval.
- A `ran` verdict resets `failed` and `retryAt`.
- `retry` (refused with a retried tag), `refused` and `stopped` keep today's behaviour.
- `run-render.ts` needs no change unless a message names the limit.

### Docs
- `docs/reference.md`: the queue steps, the watch table, "What a person does", and the sentence about `RunGitFailed` and `RunFailed`.
- `docs/design.md`: the Unattended runs and Watching sections, and the crash table's interrupt row.
- `README.md`: the watch paragraph.
- `packages/ariadne/AGENTS.md`: the `taskGit` exception.
- `tests/cli/run-isolation-docs.test.ts` asserts the backoff with its 3600 s cap, that "passes in a row failed" and the three-strikes sentences are gone, the isolation sentence and the interrupt sentence.

## Acceptance criteria
<!--
One line per criterion of the contract, written as - AC-1: what must be true.
The ids must be exactly the ids of the contract's criteria.
-->
- AC-1: An Exit thrown while the one-worker loop or the supervisor starts, resumes or integrates one task, or while the supervisor takes back and settles a worker that exited, ends only that task: its lease becomes skipped with the error's message and hint and the task worktree as reason and a null action (a bare skipped entry when the task has no lease, or when its lease cannot be read or written), queue.current is cleared, the task is not tried again in that run, and the run goes on with the other tasks and ends finished; this holds with one worker and with --workers 2, both for a task whose lease lock a live unrelated process holds when the task starts and for an Exit from the integration of a finished task; an error that is not an Exit still ends the run as RunFailed
- AC-2: A task worktree whose .ari/config.json, contract, record, lease lock or git link cannot be read never fails a run: every git query that ari runs in a task worktree (revision, ancestor and the git-path lookups included) fails with RunGitFailed instead of a plain error; recovery of any lease (including a creating lease, a lease whose worktree is gone and a lease whose lock cannot be taken) turns an Exit into that task's worktree being kept with the cause, and its lease skipped when it can be written; an integration lease whose worktree cannot be queried is taken up so that the per-task boundary records its cause; the final listing leaves out that worktree's drafts and adds one report warning naming the worktree and the cause, and the run ends finished; the watch signature records a worktree it cannot query as a value instead of ending the watch; in the broken-config-state scenario (a turn writes { into the task's .ari/config.json) the first run and the next run both end finished, the task is skipped with a reason that names .ari/config.json and the other task is integrated, and a task worktree whose .git link names a deleted administrative directory leaves the run finished with the other task integrated
- AC-3: After ari handles SIGINT, SIGTERM or SIGHUP, nothing that the signal caused reaches a caller or a record: runCommand, runLimited and every git call of the run queue wait for the process to exit instead of returning or throwing once a signal was handled, as do integrationFailure, discard, the loop and worker failure paths, the per-task boundary of AC-1, runQueue's error path and the end of the run, so no lease, report entry, run state or notification records a failure that follows from the signal; in the interrupt-verify scenario the supervisor exits 143 while it re-verifies a rebased task, the task's lease keeps the state, step and reason it had before the signal, and the next run verifies the task again and integrates it; a SIGTERM during a slow run.setup under --workers 2 records no setup failure; a SIGINT sent to the whole process group of ari run --all --workers 2 while it adds a task worktree exits 130 with the report interrupted, no run event, the task's lease still creating, and the next run integrates the task
- AC-4: A failed watch pass (a report whose state is failed, or no report) no longer ends ari run --all --watch: the next pass starts after min(interval x 2^(n-1), 3600) seconds, where n counts failed passes in a row, or as soon as the watched state changes from the state after the failed pass; a pass that ran resets the count; the log line reads '<cause>; trying again in <seconds>s'; a refused error document and a stopped queue still end the watch as before; in the watch-broken scenario the watch keeps running with every pass finished while the broken task stays skipped and the other task is integrated
- AC-5: docs/reference.md, docs/design.md and README.md say that an unreadable task worktree, a failing git command in it or any other expected error stops only that task, that an interrupt records nothing it caused, and how the watch backs off after failed passes instead of ending after three, the package's AGENTS.md says that revision and ancestor raise RunGitFailed too, and the new documentation test asserts these texts and that the three-strikes sentences are gone; the tests of the earlier task of this area, the locked queue, worker, watch and runner suites pass unchanged and the command drift test passes

## Scope
<!--
The files and areas the change touches and what it leaves alone; keep it inside the contract's scope.
-->
**Source.**
- `run-queue/boundary.ts` (new).
- `run-queue/queue.ts`: `work`, `listings`, the catch in `runQueue` and `finish`.
- `run-queue/recovery.ts`: `recoverLease` and `rebaseInProgress`.
- `run-queue/adoption.ts`: `recoverOne` and `settleRecovered`.
- `run-queue/candidates.ts`: `integrationDue`.
- `run-queue/drive.ts`: halts in the failure recorders, the exported `bare`, and the `workerFailure` guard.
- `run-queue/git.ts`: `git`, `revision`, `ancestor` and `runLimited`.
- `run-workers.ts`: `startOne`, `childExited` and `halted`.
- `interrupts.ts`: `haltIfInterrupted`.
- `runner.ts`: `runCommand`.
- `agent-process.ts`: uses `haltIfInterrupted`.
- `run-notify/notifier.ts`: `flush` sends nothing after a signal.
- `run-watch/loop.ts`: the backoff.
- `run-watch/signature.ts`: per-worktree queries as values.
- `commands/run-render.ts`: only if a message changes.

**Tests (new).**
- `tests/cli/run-isolation.test.ts` (AC-1). Each case fails on `develop` with the run `failed` and the other task not integrated:
  - a lease lock file of task `a` that holds the pid of a live `sleep` the test started: `startNew`'s `writeLease` times out with an `Exit`; the run finishes, `a` is a bare `skipped` entry naming the lock, `b` is integrated; once with one worker and once with `--workers 2`;
  - a `gitShim` that answers `rev-parse --verify --quiet --end-of-options HEAD^{commit}` with exit 1 in `a`'s worktree once a marker file exists, which `a`'s agent writes as its last step: `revisionOrFail` throws an untagged `Exit` from `integrateLease`; the run finishes, `a` is `skipped` with `HEAD names no commit` and its worktree, `b` is integrated; with one worker (from `next.start()`) and with `--workers 2` (from `childExited` → `settleChild`). After the marker is removed, the next run's recovery finds `a` done but not committed and integrates it.
- `tests/cli/run-isolation-recovery.test.ts` (AC-2):
  - the broken-config-state conversion: both runs `finished`, `a` `skipped` naming `.ari/config.json`, `b` integrated, one warning naming `a`'s worktree;
  - a task worktree whose `.git` file names an administrative directory that the test deleted: the run finishes, `a`'s worktree is kept with a `RunGitFailed` reason, `b` is integrated;
  - a lease of a blocked task whose lease lock holds the pid of a live `sleep`: recovery keeps the worktree with the lock's message, the run finishes and `b` is integrated.
- `tests/services/run-watch-signature.test.ts` (AC-2): `signatureLines` over a lease whose worktree's `.git` link is broken returns a `worktree <id> head unreadable` line instead of throwing.
- `tests/cli/run-interrupt.test.ts` (AC-3):
  - the interrupt-verify conversion: exit 143; lease `a` is `integration`/`verify` with no new reason; the next run integrates `a`;
  - `--workers 2`, a sibling task whose agent traps TERM and waits on a marker (so `pool.stop()` keeps the supervisor's clean-up pending), and a `run.setup` that is slow only in the other task's worktree (it writes a marker outside the worktree and sleeps while a flag file exists): a SIGTERM to the supervisor once the marker exists leaves the report with no `skipped` entry for the task and its lease in state `creating`, where `develop` removes the lease and records a skip; after the flag is removed, the next run removes the worktree (`creating-removed`) and integrates the task;
  - `--workers 2` with `run.notify` writing to a file, the supervisor spawned as its own process-group leader, the same TERM-trapping sibling, and a `gitShim` that runs the real `git worktree add` for the other task, writes a marker and then sleeps: `process.kill(-pid, "SIGINT")` once the marker exists gives exit 130, report `interrupted`, no run event in the notify file, the task's lease still `creating` and no bare `skipped` entry; the next run integrates the task.
- `tests/services/interrupts.test.ts`: a fixture script registers a clean-up, sends itself SIGTERM and calls `haltIfInterrupted`. It exits 143 without writing the marker that follows the call.
- `tests/services/run-watch-backoff.test.ts`, with `fakeWatch`:
  - waits of 60, 120, 240 … capped at 3600 for failed passes;
  - an early pass when the signature changes during a backoff;
  - a reset after a pass that ran;
  - no end after any number of failed passes.
- `tests/cli/run-watch-isolation.test.ts`: the watch-broken conversion. The watch prints two pass summaries in state `finished` and the idle line. SIGTERM stops it, and stderr never says "passes in a row failed".
- `tests/cli/run-isolation-docs.test.ts`: the documentation texts of AC-5.
- `tests/helpers/run-queue.ts`: `gitShim` gains an option to answer one call with a chosen exit code while a marker exists and an option to hold one call after running it, both matched on the arguments and the working directory.

**Tests (modified).** `tests/services/run-watch-refusals.test.ts`: the three-strikes test becomes "keeps retrying a failed report with a growing delay"; the stopped-queue and refused cases stay.

**Docs.** `docs/reference.md`, `docs/design.md`, `README.md`, and `packages/ariadne/AGENTS.md`.

**Left alone.**
- Unreadable lease files (`listLeases` still fails the run with its hint to delete them).
- The `stopped`-queue end of the watch.
- The notification rules beyond `flush` after a signal.
- `repo.runGit`.

## Risks and open questions
<!--
What could go wrong and what you could not settle; write None if nothing.
-->
**A run-level error lost as a task error.**
- **Risk:** an `Exit` that should end the run is now caught by the boundary and recorded as a task skip. An example is a broken main checkout, where every task start fails.
- **Mitigation:** the next tip read (`currentTip`), which is outside the boundary, still fails the run, now as `RunGitFailed`. `queue.ended` paths such as a moved branch are returned, not thrown, so they are unaffected.

**A clean-up that parks.**
- **Risk:** a clean-up that awaits `runCommand`, `runLimited` or a run-queue git call would park and never exit.
- **Mitigation:** no registered clean-up does (see Context). The `interrupts.test.ts` fixture also pins that the exit still happens with a clean-up registered. The AGENTS.md line for interrupts gains "clean-ups never call run-queue git".

**Lock timeouts in tests.** The lease-lock cases wait for `record-lock.ts`'s 10 second timeout, twice where the boundary also tries to write the lease. Those tests set their own timeout of 60 seconds.

**Watch cost.**
- **Risk:** a permanently failing watch now runs one pass an hour for ever.
- **Mitigation:** each pass is a short `ari run --all` that does no agent work when nothing is runnable. A person ends it with Ctrl-C.

**Open question for the owner.** Should a stopped queue (two tasks `unavailable` in one run, or an agent that cannot start) also back off instead of ending the watch? This design keeps today's end, because the stop is a deliberate "the cause is not task-specific" signal.
