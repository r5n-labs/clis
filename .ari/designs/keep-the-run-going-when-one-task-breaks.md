# Keep the run going when one task breaks

## Problem
<!--
What is wrong or missing, for whom, and what happens today.
-->
The reference promises: "A failing git command inside one task worktree (`RunGitFailed`) or a task record there that cannot be read stops only that task". Today several paths turn one task's expected error into a failed run, and a watch that sees three failed runs gives up. A person who leaves `ari run --all --watch` running overnight finds it ended, and the healthy tasks behind the broken one never ran.

**One broken worktree fails every run (F3).**
- `queue.ts` `listings` calls `listTasks(lease.worktree, readConfig(lease.worktree))` for every lease without a guard.
- `finish` turns the error into `queue.ended`.
- So a task worktree whose `.ari/config.json` does not parse makes every later run `failed`, even while other tasks are integrated in the same run.
- The broken-config-state reproduction shows this: run 2 is `failed` with exit 1 while `b` is integrated.

**Three failed passes end the watch.**
- `run-watch/loop.ts` ends `--watch` after `FAILED_PASSES_LIMIT = 3` failed passes in a row.
- The watch-broken reproduction exits 1 with "3 passes in a row failed".

**Unguarded per-task errors fail the run.** An `Exit` that escapes from any of these reaches `runQueue`'s catch and fails the whole run:
- `startNew`'s `writeLease`, or `driveLease`'s `claimLease`, when a lease lock is held by a live process that is not ari (`record-lock.ts` judges liveness by pid only, so a reused pid keeps a stale lock alive until its 10 second timeout);
- `runLoop`'s `patch` after the agent ran, when the lease disappeared;
- `integrateLease`'s `showTask`, `integrateTask`'s `readRecord`, and `revisionOrFail`'s untagged `Exit`, which `gitFailureAsStep` rethrows;
- recovery of a `creating` lease, of a lease whose worktree is gone and of a skipped lease that is restarted (the earlier task guards only `recoverWorktree`, in `recoverStarted`, and that catch's own lease write can throw too);
- `recoverOne`'s `ownLease` when the lease lock cannot be taken, and `endAdoption`'s `ownLease` the same way;
- `settleRecovered`'s clean-up of an integrated task.

The existing test "skips only the task whose worktree record cannot be read" passes because recovery's own catch fires first; nothing pins the start, resume and integrate paths.

**Plain errors from git in a task worktree.**
- `revision` and `ancestor` (`run-queue/git.ts`) allow exit codes 0 and 1 and throw a plain `Error` on anything else.
- `recovery.ts` `rebaseInProgress` calls `repo.gitPath`, `candidates.ts` `pointedTasks` calls `store.stateDirectory`, and `worktree.ts` `ignoredPaths` calls `repo.runGit`; all three throw plain errors too.
- `showTask` and `frozenInputsChanged` (`workflow.ts`) open the worktree's state directory through `repo.gitPath`, so they throw a plain error as well.
- A task worktree whose `.git` link names an administrative directory that is gone (pruned by ari 0.10's own `git worktree prune`, or by `git gc`) makes `git rev-parse --git-path` exit 128. Recovery and `stageOf` catch only `Exit`, so run 2 ends `failed` ("not a git repository") and the other task never runs. The watch signature's `revision(worktree, "HEAD")` throws the same error and ends the watch.

**A signal records a false failure (F4).**
- `runner.ts` `runCommand` registers `onInterrupt(killGroup)`. A SIGTERM during the supervisor's re-verification of a rebased task kills the check, and `runCommand` returns that as an ordinary failed check.
- `integrateTask` turns it into a `verify` step failure, and `integrationFailure` writes `commit`, `tip` and a reason that says "killed by a signal".
- `candidates.ts` `integrationDue` then never retries a `verify` step until the tip or the task branch moves. The task is stuck in `integration`.
- This contradicts the design's "no record changes, and the next run resumes each task". The interrupt-verify reproduction shows it.
- `runLimited` does the same for `run.setup` and `git commit`: a SIGTERM during a slow setup makes `discard` remove the lease and record a setup failure.

**A terminal's Ctrl-C reaches ari's git children.** Ctrl-C and SIGHUP go to the whole foreground process group. Agents, checks, `run.setup` and the notifier are started detached, but `repo.runGit` is not, so ari's own git children die with the signal. Their plain errors reach `runQueue`'s catch, which marks `queue.current` `unavailable`, and `finish`, which reports the run `failed` and sends a run event for an interrupted run. A killed `git worktree add` becomes a `RunGitFailed` that `startNew` turns into a removed lease and a bare skip, leaving a worktree directory that later runs refuse ("already exists and no run lease names it"). The window is wide whenever the interrupt clean-up is slow, as with `--workers`, where `pool.stop()` waits up to 15 seconds.

## Context
<!--
What already exists that this design has to respect.
List the committed knowledge entries you consulted by id, one per line: - <id>: why it matters (find them with ari memory --search <words>). Never cite a local: entry or copy its text; designs are committed.
-->
**What the earlier task of this area provides.** `resume-a-stranded-run-lease-once-its-cause` is a dependency and is committed on this branch. It makes the per-task boundary safe, because a `skipped` lease is no longer a dead end:
- A `skipped` lease joins the pick order, at most once per run, once its worktree reads and is trusted.
- `actions.ts` `skippedReason(cause, worktree)` words every skipped reason as `<cause>; fix it in <worktree>, and the next 'ari run --all' resumes the task`, and `blockedKeptReason` words the `kept` entry of a `blocked` lease.
- `drive.ts` has `skipLoop` (counts `skippedRuns` and blocks after 2), the private `bare` entry builder, `inputsChanged` (so `workerFailure` already treats an unreadable worktree as unchanged) and `blockRecord`.
- `recovery.ts` `recoverStarted` turns an `Exit` from `recoverWorktree` into a `skipped` lease (a `blocked` one stays `blocked`) plus a `kept` entry.
- `lease.ts` `storeLease` is the one serialiser of lease files.
- The watch's `didWork` counts a skipped task as no work.

**Where tasks start.**
- The one-worker loop (`queue.ts` `work`) runs `await next.start()`, and `awaitAdopted` settles adopted leases through `adoption.ts` `endAdoption`.
- The supervisor (`run-workers.ts`) runs `candidate.start()` in `startOne`, settles adopted leases through `endedAdoptions`, and in `childExited` takes the lease back with `ownLease` and settles it with `settleChild` (`settleRun`, `workerFailure` or `crashed`).
- `runQueue`'s catch makes any error the run's end and marks `queue.current` `unavailable`. The package rule says only errors that are not `Exit`s must end as `RunFailed`.

**Git in the run queue.**
- `taskGit` tags failures `RunGitFailed`; `revision` and `ancestor` are documented exceptions in `packages/ariadne/AGENTS.md`.
- `repo.gitPath(root, relative, run)` takes a `GitRunner`, so a run-queue caller can pass `taskGit`.
- `taskStateDirectory(worktree)` already resolves the state directory through `taskGit`.
- No registered interrupt clean-up calls `run-queue/git.ts`: `base-worktree.ts` removes its worktree with `Bun.spawnSync`, the queue's clean-up only reads the lease, stops a proven group, saves the report and releases the lock, and `pool.stop()` only signals workers.

**Interrupts.**
- `services/interrupts.ts` runs the registered clean-ups once, then calls `process.exit` with 130, 143 or 129, after any asynchronous clean-up settles.
- `agent-process.ts` `runTrustedProcess` and `run-workers.ts` `halted()` already park with `await new Promise<never>(() => undefined)` once `isInterrupted()`.
- `runLimited` (`run-queue/git.ts`, used for `run.setup` and `git commit`) SIGKILLs its group on an interrupt.
- Workers are not detached, so a group signal reaches them too; each stops its own detached agent group.
- Bun does not order the exit of a child that a group signal killed against its own handler of that signal. Usually the handler runs first, but under load the child's exit can settle first: the review's race reproduction lost 3 of 240 rounds at a load of about 50. A check of `isInterrupted()` right after a child exits is therefore not enough. Bun resolves `exited` of a signalled child with 128 + the signal's number (130 for SIGINT, 143 for SIGTERM, 129 for SIGHUP).
- `runCommand` and `runLimited` start their children detached, so only ari's own clean-up kills them, after it has set the interrupted flag; their order is safe.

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
- `a-test-that-fails-once-on`: a flaky run-queue test is a race to find, so the interrupt tests wait on marker files written by the check, the setup or the git shim, not on time, and the signal lands where the test means it to.
- `no-source-or-test-file-may`: the boundary and the worktree read wrapper go in their own modules, because `drive.ts` is above 500 lines.
- `spend-agents-last-run-bun-check`: each reproduction becomes a regression test that fails on the unchanged code first.

## Options
<!--
Two or more ways to solve the problem, each with what it costs.
-->
**Isolation.**
- **A. Guard each call site that can throw.** Catch around `showTask` in `driveLease` and `integrateLease`, `readRecord`, `verify`, `claimLease`, `writeLease` and so on. It costs a dozen try/catch blocks, and the next new call site reopens the hole.
- **B. One per-task boundary around every task entry point**, plus explicit guards where an error must not even reach that boundary: `listings`, recovery and the watch signature, which run outside any task start, and the git queries, which must raise an `Exit` for the boundary to catch. It costs one small module, five call sites and a few wrapper changes, and it covers future code by construction.

**Plain errors from workflow reads in a task worktree.**
- **A. Change `store.stateDirectory` or `repo.gitPath`** to raise an `Exit`. They are shared with every command, so the change reaches far beyond the run queue.
- **B. Convert every plain error from `showTask` into an `Exit`.** That would also hide programming errors, which the package rule says must end the run as `RunFailed`.
- **C. A run-queue wrapper that proves the cause.** When `showTask`, `frozenInputsChanged` or one of the task loop's own steps throws a plain error, it asks git for the worktree's state directory through `taskGit`: a broken worktree raises that `RunGitFailed`, and anything else rethrows the original error. It costs one small module and no git call on the normal path.

**Interrupt.**
- **A. Check `isInterrupted()` in `integrateTask` only.** That fixes verify, but not a killed `run.setup`, a killed `git commit`, or ari's own git children killed by a terminal's Ctrl-C.
- **B. Park in every primitive that a signal can kill, and in every failure-recording path.** The primitives are `runCommand`, `runLimited` and `run-queue/git.ts` `git`. The recording paths are `integrationFailure`, `discard`, `loopFailure`, `skipLoop`, `workerFailure`, `unavailable`, the boundary, `runQueue`'s catch and `finish`. Nothing the signal caused is then recorded. `repo.runGit` stays as it is, because it is shared with commands that have their own clean-ups.
- **C. Make `record` and `patch` no-ops after a signal.** The code would go on running, removing worktrees and moving the branch, after the signal. That is unsafe.

**Watch.**
- **A. Raise the limit.** It only delays the end.
- **B. A capped exponential backoff with an early pass when the state changes.** The watch never gives up on a transient failure and does not hammer a persistent one.
- **C. End only on a specific tag list.** It needs a classification of every failure cause that a failed report can carry.

## Decision
<!--
The option you chose, and why it beats the others.
-->
I choose **B** for isolation, **C** for workflow reads, **B** for interrupts and **B** for the watch. Each is the smallest change that holds by construction instead of by enumerating call sites, and none of them turns an unexpected error into a task skip.

### Per-task boundary
A new module `run-queue/boundary.ts` exports `withinTask(queue, id, step: () => Promise<void>): Promise<void>`:

```ts
try { await step(); }
catch (error) {
  if (!(error instanceof Exit)) throw error;
  await haltIfInterrupted();
  await skipAfterError(queue, id, error);
}
```

`skipAfterError` does the following:
1. Adds `id` to `queue.picked`, so the task is not tried again in that run, and clears `queue.current` when it is `id`.
2. Reads the lease without its lock. When it exists, it writes `{ state: "skipped", reason: skippedReason(reasonOf(error), lease.worktree), action: null }` through `patch` and records `entryOf` with `stageOf`. `agent`, `step`, `commit` and `skippedRuns` stay as they are, so recovery can still stop a proven agent group and a skipped integration keeps its re-verification. Leaving `skippedRuns` alone is intended: it counts agent loops that end `skipped`, which `skipLoop` already records, while the boundary's causes (a start, an integration step, a settle) spend no agent turn, so retrying such a task once per run costs only the step that failed, and its reason tells a person where to fix it.
3. When the lease is missing, or reading or writing it throws an `Exit` (for example, its lock is still held), it records the bare `skipped` entry with `reasonOf(error)` through the `bare` helper of `drive.ts`, which becomes exported.

It is used at:
- `queue.ts` `work`, for `next.start()`;
- `run-workers.ts` `startOne`, for both `candidate.start()` calls;
- `run-workers.ts` `childExited`, around `ownLease` and `settleChild` (everything after `pool.running.delete`);
- `adoption.ts` `endedAdoptions`, around each `endAdoption`, which the one-worker loop and the supervisor both reach.

An error that is not an `Exit` is rethrown and still ends the run as `RunFailed` in `runQueue`.

### Git queries in task worktrees
- `run-queue/git.ts` `revision` and `ancestor` keep their allowed exit codes (0 and 1), but wrap any other failure in `gitFailure` (`RunGitFailed`), as `taskGit` does. This applies to every caller. A failure in the launch checkout still ends the run, at the next `currentTip`, which runs outside the boundary. Because `ari next` and `ari task --start` reach `revision` too (through `worktrees.ts` `doneOnBranch`), these two queries carry the hint "Fix the repository state there, then run the command again", which does not name `ari run --all`; inside a run, `skippedReason` adds the run's own advice.
- `task-history.ts` `statusAt` runs `git show <commit>:<record>` through `repo.runGit`, outside `taskGit`, in a task worktree (`commitTask`, `classify`, `integratedAt`). The run queue uses `task-view.ts` `committedStatus` instead, which runs the same query through `taskGit` and reads the status the same way, so its failure is a `RunGitFailed` that stops only that task.
- `run-queue/git.ts` `git` gains an optional `stdin`, so `worktree.ts` `ignoredPaths` goes through `taskGit` too.
- `recovery.ts` `rebaseInProgress` calls `gitPath(worktree, name, (cwd, args) => taskGit(cwd, args))`.
- `candidates.ts` `pointedTasks` reads each worktree's pointer through `taskStateDirectory`, so a broken worktree is passed over like an unreadable pointer, and a pointer file that cannot be read at all (a directory in its place, no read permission) is passed over like one with invalid JSON; `recovery.ts` `pointerNames` treats it as unknown in the same way. It lists the worktrees through `worktree.ts` `listedWorktrees`, which parses `git worktree list --porcelain -z` as `repo.worktreeRoots` does but runs it through the run queue's own `git`, so this listing in the loop also waits for the interrupt handler instead of relying on the order of a killed child's exit and the handler.
- A new module `run-queue/task-view.ts` exports `inTaskWorktree(worktree, id, operation, work)`: it awaits `work`, and on an error that is not an `Exit` it proves the cause in two steps. First it calls `taskStateDirectory(worktree)`; when git cannot open the worktree it raises `RunGitFailed` whose message names the operation, the worktree and git's own error, with the original error as its cause. Then it reads the task's `.ari/config.json`, contract and record, the `.ari/packs` directory and every project pack there; when one of them exists but cannot be read (a directory in its place, no read permission, a `.ari` that is a file), it raises `RunTaskUnreadable`, naming the operation, the file and the error, with the original error as its cause. A file-system error that this probe does not explain is still the task's when its path lies in the task worktree, in that worktree's git state directory (`<git-path>/ari`, with its journal and pointer) or is the active pointer of any worktree, which `startTask`'s claim check reads; it then raises `RunTaskUnreadable` naming that path. One without a path (a `read` of a directory gives `EISDIR` without one) is matched against the active pointers of every worktree and otherwise named "a file". Any other error, a file-system error elsewhere included, is rethrown as it was. `store.ts` turns invalid JSON into an `Exit` but lets `readFileSync`'s own errors through as plain errors, and `store.ts` is shared with every command, so the run queue proves the cause instead of changing it. `readInTaskWorktree(worktree, id, operation, read)` does the same for a synchronous read that touches only the task worktree's files: any file-system error (one with an errno `code` and a `syscall`) becomes `RunTaskUnreadable`, naming the file when the probe finds it. It wraps `queue.ts` `listedDrafts`, `recovery.ts` `recordStatus` and `integrate.ts`'s `readRecord`. `taskView(worktree, id)` and `taskInputsChanged(worktree, id)` wrap `showTask` and `frozenInputsChanged` in it, and every run-queue caller of those two functions uses them: `drive.ts` (`stageOf`, `driveLease`, `integrateLease`, `startRunning`, `inputsChanged`), `candidates.ts` (`goesOn`, `worktreeFootprint`) and `recovery.ts` (`classify`).
- The steps of ari's own task loop that run `repo.runGit` in the task worktree go through `inTaskWorktree` too: `drive.ts` runs `runAgent`, `startTask` and `blockTask` in it, and `integrate.ts` runs `verify` in it. A turn that breaks its own `.git` link therefore ends as `RunGitFailed` in the existing paths (`loopFailure`, `discard`, the `verify` step), and only that task stops.
- `candidates.ts` `integrationDue` treats an `Exit` as due, so the boundary records the cause on the lease instead of the lease waiting silently. `goesOn` already treats an `Exit` as "not yet".
- A `RunGitFailed` during integration stays what it was before this task, a failure at the lease's current step (`drive.ts` `gitFailureAsStep`), but it is marked `retry`, and `integrationFailure` then writes `tip: null`. `integrationDue` retries a `verify` step only when the tip or the task branch moved, so without this a transient git failure after the rebase (step `verify`, `commit` the rebased head) would wait until something moved, while the reason told a person to run `ari run --all` again. With `tip: null` the next run integrates the task again and, because the step is still `verify`, verifies it again.
- `run-watch/signature.ts` reads each per-worktree query through a helper that returns `unreadable` for an `Exit`, and its file digests return `unreadable` for a file that exists but cannot be read, so the line still changes when the worktree is repaired and the watch never ends on it.
- `packages/ariadne/AGENTS.md`: the exception "(except the `revision` and `ancestor` queries)" becomes "(`revision` and `ancestor` raise it too, for exit codes other than 0 and 1)".

### Guards outside task starts
- **`listings`.** The per-worktree read moves into `listedDrafts(queue, worktree)`. It returns `[]` and pushes one warning, `the drafts of the task worktree <wt> are left out: <reason>`, when `readConfig` or `listTasks` throws an `Exit`.
- **`adoption.ts` `recoverOne`.** One try/catch around `ownLease` and `settleRecovered`. On an `Exit` it keeps the lease's worktree with the cause (worded by `blockedKeptReason` for a `blocked` lease and by `skippedReason` otherwise), adds the task to `queue.picked` and goes on. When the lease lock cannot be taken it cannot write the lease; the `kept` entry keeps the task out of the candidates, and `picked` keeps `recoverLeftovers` from waiting for the same lock again in that run.
- **`recovery.ts` `recoverLease`.** One try/catch around the whole body, so the missing-worktree path, the `creating` path, the restart of a skipped task and `recoverStarted` all end the same way on an `Exit`: the earlier task's handling moves into `keptAfterError`, any lease that is not `blocked` becomes `skipped` with `skippedReason`, and the worktree is listed under `kept`. Its lease write is itself guarded, so a lock that cannot be taken still leaves the `kept` entry. `keptAfterError` never forgets a live agent group: an `Exit` can come before `agentFate` (for example from `rebaseInProgress` in a worktree whose git link is broken), so it settles the lease's `agent` itself. A group that `groupState` calls `ours` is stopped through `stopProvenGroup` and recorded as `agent-stopped`; a group with other `members` stays on the lease, so the next recovery finds it; only then, or for an `empty` or `reused` group, is `agent` cleared. Otherwise a repaired worktree would get a second agent beside the first.
- **A `blocked` lease is the one refinement of "skipped".** As in the earlier task, recovery keeps a `blocked` lease `blocked` and words its `kept` entry with `blockedKeptReason`, which names the cause, the worktree and the answer command. Turning it `skipped` would drop the answer action from the report while the record still waits for that answer, so the task would stay put with nothing telling a person what to do. The earlier task's `run-resume` tests pin this, and `run-isolation-recovery.test.ts` pins it for a blocked lease whose lock cannot be taken.
- **`adoption.ts` `settleRecovered`.** It wraps `cleanUpIntegrated` the same way, keeping the worktree with `integrated, but <reason>`.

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
- through `haltIfSignalled(exitCode)` in `run-queue/git.ts` `git` and in `run-workers.ts` `runPool` after a worker exits, because of the ordering in Context. When the exit code is 129, 130 or 143, no signal has been handled yet and a clean-up is registered, it waits for the handler (a promise that `interrupted` resolves) raced against a grace of 2 seconds, then calls `haltIfInterrupted`. `git` therefore runs `runGit` with those codes allowed and builds `runGit`'s own error itself after the wait. The grace costs time only when a git child or worker exits with such a code and no signal follows, such as a git usage error (129), which is a programming error that ends the run anyway;
- in `task-view.ts` before it probes, through the probe's own `git`;
- at the top of `integrationFailure`, `discard`, `loopFailure`, `workerFailure`, `unavailable`, `skipLoop`, the boundary, `runQueue`'s catch and `finish`.

`run-notify/notifier.ts` `flush` sends nothing once `isInterrupted()`; `runTrustedProcess` already parks after a send that the signal ended.

After a signal the process therefore waits for the interrupt handler's `process.exit`, and the lease keeps what it had before the signal. In the interrupt-verify case that is `integration`, step `verify`, reason `null`, and `commit` still the pre-rebase commit. On the next run, `integrationDue` sees that the rebased head differs from `commit` and integrates the task again, and the earlier task's `reverify` makes it verify again. A `creating` lease that the signal left is removed by the next run's recovery (`creating-removed`) and the task starts afresh.

### Watch backoff
In `run-watch/loop.ts`:
- `FAILED_PASSES_LIMIT` goes away, and `WATCH_BACKOFF_CAP_SECONDS = 3600` comes in.
- A `failed` verdict:
  - increments `state.failed`;
  - computes `delay = Math.min(interval * 2 ** (state.failed - 1), WATCH_BACKOFF_CAP_SECONDS)`;
  - logs `<cause>; trying again in <delay>s` once per distinct line;
  - sets `state.retryAt = now + delay` and `state.baseline` to the signature after the pass.
- `nextCause` returns `STATE_CHANGED` when the signature moved, `TRYING_AGAIN` once `retryAt` has passed, and the unavailable retry as before.
- The loop idles in steps of the interval, and the last step before `retryAt` is shortened to end exactly there, so the passes start 60, 120, 240 … 3600 seconds apart when nothing changes.
- A `ran` verdict resets `failed` and `retryAt`.
- `retry` (refused with a retried tag), `refused` and `stopped` keep today's behaviour, as AC-4 requires: a stopped queue reports a cause that is not task-specific.
- `run-render.ts` needs no change, because no message names the limit.

### Docs
- `docs/reference.md`: the queue steps, the parallel workers' interrupt paragraph, the watch table, "What a person does", and the sentence about `RunGitFailed` and `RunFailed`.
- `docs/design.md`: the Unattended runs and Watching sections, and the crash table's interrupt row.
- `README.md`: the Ctrl-C paragraph of parallel workers and the watch paragraph.
- `packages/ariadne/AGENTS.md`: the `taskGit` exception, and "clean-ups never call run-queue git".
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
- `run-queue/boundary.ts` (new): `withinTask` and `skipAfterError`.
- `run-queue/task-view.ts` (new): `inTaskWorktree`, `taskView` and `taskInputsChanged`.
- `run-queue/integrate.ts`: `verify` through `inTaskWorktree`, and `cleanUp`, which turns an `Exit` from removing the worktree or the task branch into a kept worktree (`integrated, but <cause>`), so a task whose branch already moved is never reported `skipped`.
- `run-queue/queue.ts`: `work`, `listings` with `listedDrafts`, the catch in `runQueue` and `finish`.
- `run-queue/recovery.ts`: `recoverLease`, `keptAfterError`, `rebaseInProgress` and `classify`.
- `run-queue/adoption.ts`: `recoverOne`, `settleRecovered` and `endedAdoptions`.
- `run-queue/candidates.ts`: `integrationDue`, `goesOn`, `worktreeFootprint` and `pointedTasks`.
- `run-queue/drive.ts`: halts in the failure recorders, the exported `bare`, the `taskView` callers, and `runAgent`, `startTask` and `blockTask` through `inTaskWorktree`.
- `run-queue/git.ts`: `git` (halt and `stdin`), `revision`, `ancestor` and `runLimited`.
- `run-queue/worktree.ts`: `ignoredPaths` and `removeWorktree` through `taskGit`, so an unexpected exit code of `git worktree remove` is a `RunGitFailed` that recovery and the boundary catch.
- `run-queue/actions.ts`: `recoveryReason`, which words a kept entry with `blockedKeptReason` for a `blocked` lease and `skippedReason` otherwise, for recovery and `recoverOne`.
- `run-workers.ts`: `startOne`, `childExited` and `halted`.
- `interrupts.ts`: `haltIfInterrupted`.
- `runner.ts`: `runCommand`.
- `agent-process.ts`: uses `haltIfInterrupted`.
- `run-notify/notifier.ts`: `flush` sends nothing after a signal.
- `run-watch/loop.ts`: the backoff.
- `run-watch/signature.ts`: per-worktree queries and unreadable files as values.
- `commands/run-render.ts`: only if a message changes.

**Tests (new).** Each new regression test fails on the unchanged code first.
- `tests/cli/run-isolation.test.ts` (AC-1). Each case fails on the unchanged code with the run `failed` and the other task not integrated:
  - a lease lock file of task `a` that holds the pid of a live `sleep` the test started: `startNew`'s `writeLease` times out with an `Exit`; the run finishes, `a` is a bare `skipped` entry naming the lock, `b` is integrated; once with one worker and once with `--workers 2`;
  - a `gitShim` that answers `rev-parse --verify --quiet --end-of-options HEAD^{commit}` with exit 1 in `a`'s worktree once a marker file exists, which `a`'s agent writes as its last step: `revisionOrFail` throws an untagged `Exit` from `integrateLease`; the run finishes, `a` is `skipped` with `HEAD names no commit` and its worktree, `b` is integrated; with one worker (from `next.start()`) and with `--workers 2` (from `childExited` → `settleChild`). After the marker is removed, the next run's recovery finds `a` done but not committed and integrates it.
- `tests/cli/run-isolation-recovery.test.ts` (AC-2):
  - the broken-config-state conversion: both runs `finished`, `a` `skipped` naming `.ari/config.json`, `b` integrated, one warning naming `a`'s worktree;
  - a task worktree whose `.git` file names an administrative directory that the test deleted: the run finishes, `a`'s worktree is kept with a `RunGitFailed` reason, `b` is integrated;
  - a turn of `a` that deletes its own worktree's administrative directory: the run finishes, `a` is `skipped` with a `RunGitFailed` reason, `b` is integrated;
  - a lease of a blocked task whose lease lock holds the pid of a live `sleep`: recovery keeps the worktree with the lock's message, the run finishes and `b` is integrated.
- `tests/services/run-watch-signature.test.ts` (AC-2): `signatureLines` over a lease whose worktree's `.git` link is broken returns a `worktree <id> head unreadable` line instead of throwing.
- `tests/cli/run-interrupt.test.ts` (AC-3):
  - the interrupt-verify conversion: exit 143; lease `a` is `integration`/`verify` with no new reason; the next run integrates `a`;
  - `--workers 2`, a sibling task whose agent traps TERM and waits on a marker (so `pool.stop()` keeps the supervisor's clean-up pending), and a `run.setup` that is slow only in the other task's worktree (it writes a marker outside the worktree and sleeps while a flag file exists): a SIGTERM to the supervisor once the marker exists leaves the report with no `skipped` entry for the task and its lease in state `creating`, where the unchanged code removes the lease and records a skip; after the flag is removed, the next run removes the worktree (`creating-removed`) and integrates the task;
  - `--workers 2` with `run.notify` writing to a file, the supervisor spawned as its own process-group leader, the same TERM-trapping sibling, and a `gitShim` that runs the real `git worktree add` for the other task, writes a marker and then sleeps: `process.kill(-pid, "SIGINT")` once the marker exists gives exit 130, report `interrupted`, no run event in the notify file, the task's lease still `creating` and no bare `skipped` entry; the next run integrates the task.
- `tests/services/interrupts.test.ts`: a fixture script registers an asynchronous clean-up, sends itself SIGTERM and calls `haltIfInterrupted`. It exits 143 without writing the marker that follows the call; a control run without the call writes it, which shows that the process was still running code. A second fixture mode pins the ordering deterministically: a fake `git` exits 130 at once and sends SIGINT to the fixture 0.1 seconds later from a background job, so the child's exit always settles first. The fixture exits 130 without writing its marker, where the unchanged code lets `git` throw and writes it.
- `tests/cli/run-isolation.test.ts` also pins: a `git show <commit>:.ari/tasks/a.json` that fails in `a`'s worktree leaves the run finished, `a` in `integration` at step `commit` with a `git show failed in` reason and `b` integrated, and the next run integrates `a`; a launch-checkout `git worktree list` that fails is the non-`Exit` control that still ends the run as `RunFailed`; and a `rev-parse` of the integration branch that fails right after `a`'s rebase leaves `a` at step `verify`, and the next run verifies it again and integrates it.
- `tests/cli/run-isolation-recovery.test.ts` also pins a directory in place of `.ari/config.json` and of the task's record (both runs finished, the reason, the kept entry and the warning name the file, `b` integrated), and a broken git link under a live agent group whose run was SIGKILLed: the next run records `agent-stopped`, the group is gone, the lease is `skipped` with no agent, and once the link is restored the run after integrates the task.
- `tests/services/run-watch-backoff.test.ts`, with `fakeWatch`:
  - pass starts 60, 120, 240 … seconds apart, capped at 3600, for failed passes;
  - an early pass when the signature changes during a backoff;
  - a reset after a pass that ran;
  - no end after any number of failed passes.
- `tests/cli/run-watch-isolation.test.ts`: the watch-broken conversion. The watch prints two pass summaries in state `finished` and the idle line. SIGTERM stops it, and stderr never says "passes in a row failed".
- `tests/cli/run-isolation-docs.test.ts`: the documentation texts of AC-5.
- `tests/helpers/run-queue.ts`: `gitShim` gains an option to answer one call with a chosen exit code while a marker exists and an option to hold one call after running it, both matched on the arguments and the working directory.

**Tests (modified).** `tests/services/run-watch-refusals.test.ts`: the three-strikes test becomes "keeps retrying a failed report with a growing delay", and the count-reset test follows the new waits; the stopped-queue and refused cases stay.

**Docs.** `docs/reference.md`, `docs/design.md`, `README.md`, and `packages/ariadne/AGENTS.md`.

**Left alone.**
- Unreadable lease files (`listLeases` still fails the run with its hint to delete them).
- The `stopped`-queue end of the watch.
- The notification rules beyond `flush` after a signal.
- `repo.runGit`, `store.stateDirectory` and `workflow.ts`.

- A plain error that is not a git failure in the task worktree, such as a programming error, still ends the run as `RunFailed`, by the package rule: `inTaskWorktree` rethrows it whenever git still works there.

## Risks and open questions
<!--
What could go wrong and what you could not settle; write None if nothing.
-->
**A run-level error lost as a task error.**
- **Risk:** an `Exit` that should end the run is now caught by the boundary and recorded as a task skip. An example is a broken main checkout, where every task start fails.
- **Mitigation:** the next tip read (`currentTip`), which is outside the boundary, still fails the run, now as `RunGitFailed`. `queue.ended` paths such as a moved branch are returned, not thrown, so they are unaffected.

**A plain error hidden as a git failure.**
- **Risk:** `taskView` could report a broken worktree for an error that has another cause.
- **Mitigation:** it rethrows the original error unless git itself fails in that worktree, and the `RunGitFailed` it raises carries git's own message.

**A clean-up that parks.**
- **Risk:** a clean-up that awaits `runCommand`, `runLimited` or a run-queue git call would park and never exit.
- **Mitigation:** no registered clean-up does (see Context). The `interrupts.test.ts` fixture also pins that the exit still happens with a clean-up registered. The AGENTS.md line for interrupts gains "clean-ups never call run-queue git".

**An interrupted setup that dirtied its worktree.** The next run's recovery removes a `creating` worktree without `--force`, so a setup that the signal stopped after it wrote files that git does not ignore leaves the lease `skipped` and the worktree under `kept` with its paths and the removal command, as the earlier task reports any worktree that git refuses to remove. The setup snapshot lives in the interrupted process, so ari cannot restore it later.

**Lock timeouts in tests.** The lease-lock cases wait for `record-lock.ts`'s 10 second timeout, once per lock that ari tries, so those tests set their own timeout of 120 seconds.

**A plain error hidden as an unreadable file.**
- **Risk:** `inTaskWorktree` could report an unreadable file for an error with another cause.
- **Mitigation:** for an error that is not a file-system error it does so only when its own read of one of the task's files fails with a file-system error, so the file really cannot be read and the task could not go on anyway; the original error stays the cause, and a programming error still ends the run as `RunFailed`. A file-system error counts as the task's only when its path lies in that task's worktree or git state, or is an active pointer, so a failing write elsewhere that names its file, such as the run ledger or the claim lock under the common git directory, still ends the run as `RunFailed`. A file-system error without a path that no probe explains (an `ENOSPC` on a write, say) is counted as the task's, because ari was working in that worktree; it stops that task with the error's own message, and the next task meets the same cause if it is not the task's.

**One unreadable active pointer stops every fresh start.**
- **Risk:** `workflow.ts` `startTask` checks the active pointer of every worktree (`worktrees.ts` `claimsElsewhere`), and that shared code lets a file-system error through, so while one task worktree's pointer cannot be read, every task that the run starts afresh is skipped too.
- **Mitigation:** each such task's reason names that pointer, so a person sees what to repair, and tasks already under way go on; the docs say so. Treating such a pointer like one with invalid JSON in `claimsElsewhere` needs a change to `src/services/worktrees.ts`, which is outside this contract's scope, so it is left for a later task.

**Git children of shared code.**
- **Risk:** the workflow reads and steps (`showTask`, `startTask`, `verify`, `runAgent`) still start their own git children through `repo.runGit`, which this task leaves alone. A Ctrl-C that kills one of them, with its exit settled before the handler, gives a plain error.
- **Mitigation:** `inTaskWorktree` probes git again through the run queue's `git` before it decides anything, and the boundary, `runQueue`'s catch and `finish` stop at `haltIfInterrupted`, which catches the signal whenever its handler ran first, as it usually does. In the rare order where the child's exit settles first, the plain error can still reach `runQueue`'s catch, which may mark the task being driven `unavailable` and send a failed run event before the handler writes the `interrupted` report. Closing that window needs `repo.runGit` to report a signal exit, a change to shared code outside this contract's scope, so it is left for a later task.

**The signal grace.**
- **Risk:** a git child or worker that exits with 129, 130 or 143 without a signal to ari costs up to 2 seconds.
- **Mitigation:** such an exit without a signal is a git usage error (a programming error that ends the run) or a signal that someone sent to that child alone; both are rare, and the wait is bounded.

**Watch cost.**
- **Risk:** a permanently failing watch now runs one pass an hour for ever.
- **Mitigation:** each pass is a short `ari run --all` that does no agent work when nothing is runnable. A person ends it with Ctrl-C.

None of these needs a person's decision.
