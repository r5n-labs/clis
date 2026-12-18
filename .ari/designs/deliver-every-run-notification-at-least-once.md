# Deliver every run notification at least once

## Problem
<!--
What is wrong or missing, for whom, and what happens today.
-->
`run.notify` exists so that a person learns at once when an unattended run needs them. Two defects in `run-notify/notifier.ts` lose exactly those messages.

**F2a: de-duplication by outcome only.**
- `taskEntered` drops an event when `seen.get(id) === outcome` in this run, or when `earlier.get(id) === outcome` in the newest earlier report.
- So a task that is blocked again with a different question, waits again at a later stage, or fails integration again for a new reason is never announced.
- notify-dedup reproduction: run 1 sends "Question number 1". The person answers, the agent blocks with "Question number 2" in run 2, and nothing is sent.

**F2b: no delivery guarantee.**
- The pending list lives in memory. `flush` sends each event once and keeps only a warning per cause.
- A notify command that fails (network down, chat service unavailable) loses every event of that run for good.
- notify-lost reproduction: run 1 warns "run.notify exited 1", and run 2 delivers no task events.

**`skipped` is never announced** (`ANNOUNCED_OUTCOMES`). The earlier tasks of this area made `skipped` resumable and bounded, and a skipped task often needs a person to fix its cause, but nobody is told.

## Context
<!--
What already exists that this design has to respect.
List the committed knowledge entries you consulted by id, one per line: - <id>: why it matters (find them with ari memory --search <words>). Never cite a local: entry or copy its text; designs are committed.
-->
**Notifier.**
- `queue.ts` creates the notifier with `runNotifier({ clock, config, paths, report, root })` right after `takeRunLock`, so only the holder of `lock.json` builds one.
- `drive.ts` `record` calls `taskEntered` for every report entry. `record` is synchronous and is also called from synchronous places (`adopt`, `skipInvalid`, `refreshTotals`).
- Entries carry `stage: null` from `entryOf` unless the recorder adds `stageOf`. Since the earlier tasks, `settleState`, `startRunning`, `unavailable`, `skipLoop`, the boundary's `skipAfterError`, `startChild`, `endAdoption`, the listing and `announceRecovered` add it. These recorders of a lease-backed entry do not:
  - `loopFailure` for `AgentStartFailed` (`unavailable`);
  - `waitForTrust` (`waiting`);
  - `integrationFailure` (`integration`);
  - `discard` when the removal is refused (`skipped`);
  - `run-workers.ts` `crashed` for its final `skipped` entry;
  - `adoption.ts` `adopt`, which records the adopted lease's state, for example a `blocked` lease that a person's `ari run` in the worktree took over.
- `stageOf` returns `null` for a missing worktree, for a task whose files cannot be read, and for a task that is not active or blocked; so integrated and `integration` entries (a done record) get `null` from it as well.
- `OUTCOMES` maps both `creating` and `running` leases to the outcome `running`, so `startNew`'s first entry looks like a started loop.
- `adoption.ts` `announceRecovered` calls `taskEntered` only for leases whose state changed in recovery, and for `integrated` after a clean-up. `settleRecovered` calls it only when `queue.notify.enabled`.
- `finish` calls `runEnded` after the final state is set, then `flush`, then adds `warnings()` to the report.
- Flush points:
  - the top of every one-worker pass;
  - after each candidate start;
  - before the supervisor waits;
  - in `finish`.
- An interrupted run sends no run event: `finish` waits in `haltIfInterrupted`, and `flush` stops once `isInterrupted()`. `runTrustedProcess` parks after a send that the signal ended, so it never returns a result.
- Each send is `run-notify/send.ts` `sendEvent`: a trusted, reaped process with a timeout, output appended to `run/logs/<run>/notify.log` (mode 0600) after a heading. It returns a `NotifyFailure` with a cause of `trust`, `start`, `exit`, `timeout` or `error`.
- `NotifyEvent` is version 1 and its fields are documented. Adding a field would change a format that consumers parse, so this design keeps the event as it is.

**Run state and writers.**
- Run state lives under `<git common dir>/ari/run/` (`run-queue/paths.ts`). `takeRunLock` publishes `lock.json` exclusively when there is none and takes over a dead one under `locks/lock.lock`; `releaseRunLock(paths, run)` removes it only while it names that run.
- `writeFileAtomically(path, text, { mode })` from cli-core writes a temporary file beside the target and renames it.
- Lease and report files are parsed with the `domain/validate` readers (`readObject`, `readMap`, `readList`, `readEnum` and the scalar readers), which wrap banditypes. `report-schema.ts` exports `TASK_OUTCOMES` and `lease-schema.ts` `readAction`.
- Run logs beyond the newest 20 runs are pruned (`run-ledger/retention.ts`); the run that `lock.json` names is never pruned.

**Watch.**
- `run-watch/loop.ts` starts a pass on a signature change, an `unavailable` retry after 15 minutes or a backoff retry after a failed pass. Every pass is a full `ari run --all`, which retries `unavailable` leases, resumes `skipped` ones and takes up `integration` leases. Its dependencies are injected (`WatchDeps`), and `tests/helpers/run-watch.ts` `fakeWatch` drives them with a fake clock; every watch test builds its dependencies through `fakeWatch`.
- `run-watch/watch.ts` `settingsOf` reads `.ari/config.json` before every step and keeps the branch and interval.
- The signature covers refs, lease files, pointers and worktree files, not `notify.json` or `lock.json`, so the watch's own writes start no pass.
- The reference says today that the watch takes no lock.

**Existing tests.**
- `tests/cli/run-notify.test.ts` pins that a skipped task is not announced. This task changes that test.
- `run-notify-failures.test.ts`, `run-notify-trust.test.ts` and `run-notify-workers.test.ts` pin one warning per cause, an unchanged outcome, state and exit code, the files in the run's log directory, and the event order with workers. They are locked.
- `run-watch.test.ts` pins that, without `run.notify`, no `lock.json` exists between passes; it is locked.

**Committed knowledge consulted:**
- `ari-covers-the-run-loop-task`: notifications when a run needs a person are one of the gaps this area closes. There is no daemon and no database, so the outbox is one JSON file in the run directory, and the watch's own delivery holds the existing run lock.
- `no-source-or-test-file-may`: the outbox and the watch's delivery get modules of their own beside the notifier.
- `spend-agents-last-run-bun-check`: the two reproductions become regression tests that fail on the code before this task.
- `an-interrupt-regression-test-for-ari`: an interrupt test must keep the clean-up under test pending, so the delivery interrupt test holds the notifier on a marker.

## Options
<!--
Two or more ways to solve the problem, each with what it costs.
-->
**De-duplication.**
- **A. Hash the whole event.** The `run` field changes every run, so every waiting task would be re-sent every run.
- **B. Key on (outcome, stage, reason, action)**, with the stage filled by every recorder, and forget the delivered key when the task's agent loop starts. It costs one comparison and a few `stageOf` calls, and it catches every new question, stage or cause without repeating unchanged ones. `unavailable` keys on (outcome, stage) only, because its reason names a log of the run.

**Delivery.**
- **A. Retry within the run only**, a fixed number of times. An outage longer than the run still loses events, and retries slow the run.
- **B. A persisted outbox with per-event attempts and a capped exponential backoff**, retried at the first flush of every later run. It costs one small file and a module.
- **C. Write events to a spool directory for an external sender.** That moves delivery out of ari and needs another process, close to the daemon the owner ruled out.

**Dropping.** A count or age limit bounds a queue that is already bounded by replacement (one event per task and one run event), and a cron run every five minutes would burn a count limit within a short outage. Never dropping costs nothing but a queue that keeps waiting for the notifier; a person can delete the file.

**Retry under `--watch`.**
- **A. Start a pass when notifications are due.** Every pass also retries `unavailable` leases and resumes `skipped` ones, so an outage that hits the agent and the notifier together would retry paid work every 30, 60, 120 seconds and bypass the 15 minute retry and the skipped rule.
- **B. Retry only in passes started for another cause.** A blocked task whose notification failed while nothing else happens is never retried until a person acts, and the person does not know.
- **C. Deliver from the watch process itself between passes, under `lock.json`.** It costs one exclusive lock publish and a flush, and starts no queue work.

**`skipped`.** Either keep it silent, so a person learns only from the report, or announce it like the other outcomes. With keyed de-duplication a repeated identical skip is not re-sent, so announcing it costs little noise.

## Decision
<!--
The option you chose, and why it beats the others.
-->
I choose **B** for de-duplication and for delivery, never drop an event, choose **C** for the watch, and announce `skipped`. Together they give "every distinct state a person should see is delivered at least once" without repeating unchanged ones, and they stay inside the run directory.

### `run-notify/outbox.ts` (new)
The file is `notifyOutboxPath(paths)`, `join(paths.run, "notify.json")`, added to `run-queue/paths.ts`. Its format:

```json
{
  "version": 1,
  "delivered": { "<task id>": { "outcome": "waiting", "stage": "design", "reason": "…", "action": { "cwd": "…", "command": "…" } } },
  "pending": [ { "event": { "version": 1, "kind": "task", "…": "…" }, "attempts": 0, "lastAttempt": null, "lastRun": null } ]
}
```

A key of `unavailable` holds `outcome` and `stage` only. `lastAttempt` is the time of the last failed send and `lastRun` the run that made it.

Reading and writing:
- `readOutbox(paths, run)` parses the file with the `domain/validate` readers; `events.ts` gets `readNotifyEvent` beside the event type. It throws only for an error that is not a file or validation error:
  - a missing file gives a seeded outbox and no warning;
  - a file that cannot be read or parsed gives the same seeded outbox and the warning `<path> cannot be read (<cause>); ari starts a new queue of notifications from the newest report that sent any`.
- Seeding: `delivered` holds the keys of the announced entries, `skipped` excepted, of the newest report before `run` whose run directory holds a `notify.log`, that is, a run in which ari sent at least one event. ari 0.10 never announced `skipped`, so those entries stay unsent. Without such a report `delivered` is empty; `pending` is always empty.
- An older report has entries with a worktree but `stage: null` from recorders that did not fill the stage yet (`AgentStartFailed`, `adopt`). Their seeded key leaves `stage` out, and such a stageless key matches an entry whose key equals it apart from the stage; on that match the delivered key takes the entry's full key and nothing is queued. The queue never writes a stageless key, so after the first comparison the key is exact.
- `storeOutbox(paths, outbox)` writes `stableStringify(outbox)` with `writeFileAtomically` and mode 0600 and returns the cause of a file error instead of throwing it; `writeOutbox(paths, outbox)` turns that cause into the run's warning `<path> cannot be written (<cause>); ari keeps this run's notifications in memory`.

Pure rules, all on an in-memory outbox:
- `entryKey(entry)` returns `{ outcome, stage, reason, action }`, or `{ outcome, stage }` for `unavailable`; keys are compared with `stableStringify`.
- `queueTask(outbox, report, entry, fresh)`: the last event of the task is its pending event when there is one, else its delivered key. Unless `fresh`, when the entry's key equals it (or matches a stageless seeded key, which then takes the full key), nothing is queued; otherwise the task's pending event is replaced by `{ event: taskEvent(report, entry), attempts: 0, lastAttempt: null, lastRun: null }` at the end of the queue. It returns whether the outbox changed.
- `forgetStarted(outbox, id)`: when the task's last event is not `unavailable`, it deletes `delivered[id]` and returns `true`, which tells the notifier to queue the task's next announced entry as a fresh event, replacing a queued one even when the keys are equal. A queued event stays until then, so a run that ends before the next entry still delivers it, and nothing is dropped.
- `queueRun(outbox, event, finished)` removes every pending run event, appends the new one, deletes `delivered[id]` for every id for which `finished(id)` is true, and returns the run events it replaced.
- `withdrawRun(outbox, run, replaced)` removes the pending run event of `run`, if it is still queued, and appends the `replaced` ones again; it returns whether the outbox changed.
- `retryDelay(n) = Math.min(NOTIFY_RETRY_BASE_MS * 2 ** (n - 1), NOTIFY_RETRY_CAP_MS)`, with base 30 000 and cap 3 600 000.
- `dueEvents(outbox, now, run)` returns, in queue order, the pending events with `attempts === 0`, or with `lastRun !== run` when `run` is not null, or with `now - lastAttempt >= retryDelay(attempts)`.
- `flushOutbox(outbox, send, clock, run, save)` is the one flush, shared by the notifier and the watch. It works through `dueEvents` in order:
  1. If `isInterrupted()`, it stops.
  2. It calls `send(event, heading)`. The heading is `[ari] <time> task <id> <outcome>` or `[ari] <time> run <state>`, plus ` (attempt <n>)` from the second attempt on.
  3. On success it removes that entry, if it is still queued, and sets `delivered[id]` to the sent event's key for a task event.
  4. On a failure it increments `attempts`, sets `lastAttempt` and `lastRun`, moves the entry to the end of the queue (only if it is still queued; a newer event may have replaced it meanwhile), calls `save()`, and returns the failure.
  5. After each success it calls `save()`, and stops when that returns `false`; it returns `null` when every due event it reached was sent. The run's save always returns `true`, because the run keeps its queue in memory; the watch's returns whether the write succeeded.
- `notificationsDue(paths, now)` is for the watch. It reads the file without seeding and is true when `dueEvents(outbox, now, null)` is not empty. A missing or unreadable file is not due.

### `run-notify/notifier.ts`
The notifier keeps the outbox read at its start, the `failures` map and one `notify.json` warning: the first problem of reading or writing the file in this run. Every change is persisted with `writeOutbox`; after a failed write the run goes on with the in-memory queue and tries the write again at the next change. A run without `run.notify` keeps the `SILENT` notifier and never touches the file.

- `taskEntered(entry)`: if the outcome is not announced, return. Then `queueTask`, with `fresh` when the task is in this run's `started` set, which it leaves, and persist when the outbox changed. `queueTask` alone decides whether the entry repeats the last event, so the notifier keeps no key of its own.
- `taskStarted(id)` is new. It calls `forgetStarted`; when that returns `true` it adds the id to `started` and persists. A task that blocks again with the same question after an answer is therefore announced again, a `run.setup` that keeps failing the same way, which never starts a loop, is not, and a task that stays `unavailable` is announced once.
- `runEnded(done)` calls `queueRun` with the run event, keeps the run events it replaced, and forgets the delivered key of every task that is in `done`, the ids that are `done` at the tip of `run.branch` as `listings` read it, and that neither appears in `report.tasks` nor has a lease file (`leaseIds`). A task that is not done keeps its key however many runs leave it out, so a run that stops before it reaches a bare entry (a branch problem, an invalid contract, a failing `run.setup`) does not make the next run announce that unchanged entry again. When `listings` fails, `done` is empty and nothing is forgotten.
- `interrupted()` is new. The queue's interrupt clean-up calls it before it saves the report as `interrupted` and releases `lock.json`: it withdraws this run's queued run event with `withdrawRun`, gives back the run events that event replaced, writes the outbox once more and then stops writing, so nothing writes `notify.json` after the lock is gone. `runQueue` keeps that clean-up registered until `finish` returns, and `finish` calls `haltIfInterrupted` after `listings` and after the final flush, so a signal during the run's last send point leaves the run `interrupted`, removes `lock.json` and leaves no run event for a later run to send.
- `flush()` calls `flushOutbox` with `sendEvent` and the run's id, adds the failure's warning per cause as today, and persists after every send.
- `warnings()` returns the `notify.json` warning, then one warning per failure cause.
- `ANNOUNCED_OUTCOMES` gains `skipped`, and `earlierOutcomes` goes away.

### Stage on every announced entry
`drive.ts` gets `withStage(entry)`, which fills `stage` with `stageOf(entry.worktree, entry.id)` for an entry with a worktree and `null` otherwise, and `recordWithStage(queue, entry)`, which records the result. Every recorder of an entry backed by a lease uses them: `loopFailure`, `waitForTrust`, `integrationFailure`, `discard`'s refused removal, `integrateLease`, `skipLoop`, `settleState`, `unavailable`, `startRunning`, the boundary's `skipAfterError`, `run-workers.ts` `crashed` and `startChild`, and `adoption.ts` `adopt`, `endAdoption` and `announceRecovered` (also for `integratedEntry`). `adopt` therefore becomes asynchronous, and so do `adoptLive` and `adoptLease`; `queue.ts` `work` and `run-workers.ts` `refill` and `takeBack` await them. `adopt` still sets `queue.adopted`, `queue.drivers`, `queue.worker` and the `recovered` entry synchronously before it awaits the stage, so nothing can see the lease as not adopted meanwhile. Bare entries keep `stage: null`. The queue and recovery thus build the same key for the same lease.

`drive.ts` `startRunning` calls `queue.notify.taskStarted(id)` only when it returns `true`, after the frozen-inputs check, that is, when the agent loop really starts, in both the one-worker loop and `startChild`. A lease that it settles straight back to `waiting` for a changed contract, and the `creating` entry of `startNew`, do not count as a start.

### Recovery announcements
`adoption.ts` `announceRecovered` calls `taskEntered` with the recovered lease's entry, stage filled, whenever the lease exists after recovery, not only when its state changed; key de-duplication drops the unchanged ones. The clean-up case keeps its `integrated` entry.

### Watch delivery
- `run-queue/lock.ts` exports `takeFreeRunLock(paths, fields): boolean`. It publishes `lock.json` exclusively and returns `false` when any lock exists, live or dead; a dead one is left for the next pass to take over and report.
- `run-notify/deliver.ts` (new) exports `deliverQueued({ config, root, paths, clock })`, which returns `{ delivered, failures }`, or `null` when it delivered nothing because it could not run:
  1. Without `run.notify`, or without a report, it returns `null`. Otherwise `run` is the newest report's run id; it names `lock.json`'s run and the `notify.log` that the sends append to, so no new log directory is created, and retention keeps that run while the lock names it.
  2. It calls `takeFreeRunLock` with this process's pid and start token; when a lock exists it returns `null`. A file error while it creates the lock is returned as a failure with the cause `lock` and the warning `<path> cannot be created (<cause>)`, so it never ends the watch.
  3. It registers an interrupt clean-up that releases the lock.
  4. Holding the lock, it reads the outbox, so it never writes back a copy that a run changed meanwhile; an unreadable or missing one ends the delivery with `null`. It writes the outbox back before it sends anything: when that fails, it sends nothing and returns a failure with the cause `queue` and the warning `<path> cannot be written (<cause>); the watch sends no queued notification until it can`, so a file that can be read but not replaced never makes every check send the same event again. It calls `flushOutbox(outbox, send, clock, null, save)`, whose save writes the outbox and stops the flush with the same failure when the write fails, and releases the lock and the clean-up in a `finally`. A file error while it removes its lock, as when a person made `lock.json` unreadable meanwhile, is added as a failure with the cause `lock` and the warning `<path> cannot be removed (<cause>); the watch no longer holds it, so remove it by hand`, so it never ends the watch either. `failures` holds the send's failure, the write's and the removal's, each with its cause and warning.
- `run-watch/watch.ts` keeps the configuration that `settingsOf` reads from the launch checkout before every step and passes it to the delivery. A pass refuses uncommitted configuration changes because task worktrees use the committed one; a notification runs in the main checkout and never in a task worktree, so the delivery uses the configuration a person has there, and `sendEvent`'s trust check still refuses a `run.notify` that nobody trusted on this machine. It passes `WatchDeps.notificationsDue = () => config?.run.notify !== undefined && notificationsDue(paths, Date.parse(clock()))` and `WatchDeps.deliver = () => deliverQueued(...)`.
- `loop.ts`: when `nextCause` returns `null`, the loop calls `deliver()` if `notificationsDue()`, logs `delivered <n> queued notification(s)` when `n` is above 0, and logs a failure's warning only when its cause has not been logged yet; the set of logged causes is cleared by a delivery without a failure. It then waits as before. Due notifications never become a cause for a pass and never change the baseline, the unavailable timer or the backoff.
- `fakeWatch` gets defaults of `() => false` and a recording `deliver`, and setters for both.

### Docs
- **reference.md:**
  - Notifications: the key, `skipped` announced, `notify.json` with its fields and schedule, the seeding, that nothing is dropped and a person may delete the file, that a queued event which the task's next entry repeats is sent once, the watch's delivery, and that delivery is at least once, so a consumer may see an event twice when a send timed out after delivering;
  - the run-state file list gains `notify.json`;
  - the Watching section: the watch takes `lock.json` only to deliver queued notifications between passes, and only when no lock exists; the sentence that the watch takes no lock goes. It also says what a person sees meanwhile: the lock names the newest report's run and the watch's pid, so a person's `ari run --all` is refused with `RunInProgress` naming that pid until the delivery ends (at most one notify timeout plus the sends that succeed), and a run that finds the lock of a watch that died while delivering takes it over and reports `took over the lock of run <newest report's run> (pid <the watch's pid>)`, while `ari doctor` meanwhile warns that the lock names that run and its process is gone; the reference's `run lock` row says that such a lock can be a watch's delivery.
- **design.md:** the Notifications section, the watch paragraph and the state table.
- **SECURITY.md:** `notify.json` holds the same untrusted reasons and absolute paths as the events, with mode 0600, in the git directory: a queued event until it is delivered, and the outcome, stage, reason and action of the last event delivered for each task until that task is done on the integration branch, holds no lease and is left out of a run's report.
- **README.md:** the guarantee, in one sentence, and the watch paragraph, which says today that the watch holds no lock between passes: it takes `lock.json` briefly to deliver queued notifications.
- **AGENTS.md** (package): `run-notify/outbox.ts` is the one writer of `notify.json`, and only the holder of `lock.json` writes it.
- `tests/cli/run-notify-docs.test.ts` asserts these texts.

## Acceptance criteria
<!--
One line per criterion of the contract, written as - AC-1: what must be true.
The ids must be exactly the ids of the contract's criteria.
-->
- AC-1: With run.notify set, a task event is queued when the task's report entry differs in outcome, stage, reason or action from the last event this clone delivered or queued for it (for unavailable, in outcome or stage only), or when its agent loop started since an event that was not unavailable; every recorder of an announced entry backed by a lease fills its stage, so recovery and the queue build the same key; an unchanged entry in a later run is not sent again, a run.setup that fails the same way in two runs is announced once, and a task that stays unavailable is announced once and again when it is blocked; skipped is announced like the other outcomes; the recovery at run start queues an event whenever a recovered lease's entry changes, not only its state; in the notify-dedup scenario a task blocked again with a second question is delivered with the second question
- AC-2: Queued events persist in <git common dir>/ari/run/notify.json (version 1, mode 0600, written atomically) until they are delivered or replaced: a flush sends the due events in order, stops at the first failure, counts that attempt and moves the failed event to the end of the queue; an event is due when it was never attempted, at the first flush of every later run, and otherwise once min(30 s x 2^(attempts-1), 1 h) has passed since its last attempt; a newer event for a task replaces its queued one and a newer run event replaces older queued run events, so the queue holds at most one event per task and one run event, and no event is dropped for its number of attempts or its age; in the notify-lost scenario the event whose send failed in the first run is delivered by the second run, and an event whose send fails in 30 runs a minute apart is still queued and is delivered by the first run whose send succeeds
- AC-3: A missing or unreadable notify.json is seeded with the announced entries, other than skipped, of the newest earlier report whose run wrote a notify.log, so the first run after an upgrade or a corruption sends nothing that was announced before, and an unreadable one also adds one report warning; a notify.json that cannot be read or written never fails the run: ari adds one warning and keeps the queue in memory for that run; a failure, a timeout, a trust refusal or a command that cannot start still adds at most one warning per cause and never changes a task outcome, the report state or the exit code; a run without run.notify writes no notify.json; an interrupted run sends nothing after the signal and no run event, and the next run delivers the events it had queued
- AC-4: Between passes, ari run --all --watch delivers the queued notifications that are due by the schedule of AC-2 itself instead of starting a pass: only while no lock.json exists, it creates lock.json for its own process, sends the due events from notify.json, writes notify.json and removes lock.json again, also when it is interrupted, and logs how many it delivered and each failure cause once; due notifications never start a pass, so an unavailable lease is not retried before its 15 minutes and a skipped lease is not resumed because of them; a notification that failed while the watch had nothing else to do is delivered once the notifier works again
- AC-5: docs/reference.md describes the de-duplication key, the announced outcomes including skipped, notify.json and its fields, the retry schedule, that nothing is dropped, and the watch's own delivery under lock.json, lists notify.json among the run state files and no longer says that the watch never takes the lock; docs/design.md, SECURITY.md and README.md describe the delivery guarantee and what notify.json stores; the new documentation test asserts these texts; the earlier tasks' tests, the locked notify, queue and watch suites pass unchanged and the command drift test passes

## Scope
<!--
The files and areas the change touches and what it leaves alone; keep it inside the contract's scope.
-->
**Source.**
- `run-notify/outbox.ts` (new): the file, the seeding, the key, the queue rules, the schedule, `flushOutbox` and `notificationsDue`.
- `run-notify/deliver.ts` (new): `deliverQueued`.
- `run-notify/notifier.ts`: the key, `taskStarted`, the persisted queue.
- `run-notify/events.ts`: `skipped`, `readNotifyEvent`, and `earlierOutcomes` removed.
- `run-queue/paths.ts`: `notifyOutboxPath`.
- `run-queue/lock.ts`: `takeFreeRunLock`.
- `run-queue/drive.ts`: `withStage`, `recordWithStage` and the `taskStarted` call in `startRunning`.
- `run-queue/adoption.ts`: `announceRecovered`, the asynchronous `adopt`, `adoptLive` and `adoptLease`.
- `run-queue/boundary.ts` and `run-queue/queue.ts`: the stage helper and the awaited `adoptLive`.
- `run-workers.ts`: `crashed` and the awaited adoption.
- `run-watch/watch.ts` and `run-watch/loop.ts`: `notificationsDue` and `deliver`.
- `run-ledger/notify-log.ts`: unchanged unless the heading needs it.

**Tests.**
- `tests/cli/run-notify.test.ts` (modified): the first test now expects the `s skipped` event in run 1, after `d` and `e`, and still only the run event in run 2.
- `tests/cli/run-notify-dedup.test.ts` (new):
  - the notify-dedup conversion (both questions delivered, in order);
  - a waiting task left untouched for two runs, announced once;
  - a task that goes from `integration` with one reason to `integration` with another, announced twice;
  - a `run.setup` that fails the same way in two runs, whose bare `skipped` is announced once;
  - a task skipped by its loop and not resumed in the next run (its configuration still broken), announced once across both runs, which pins the stage that recovery and the queue fill alike;
  - a task whose agent fails in two runs: one `unavailable` event, then one `blocked` event;
  - a task skipped for a branch problem, without a lease, then a run that stops on two `unavailable` tasks before it reaches that task, then a run that skips it the same way: one `skipped` event; the integrated tasks keep their keys in the run that lists them and lose them in the next.
- `tests/cli/run-notify-outbox.test.ts` (new):
  - the notify-lost conversion, with a notifier that fails while a flag file exists: run 1 warns once and leaves `notify.json` (mode 0600) with the task event and run 1's run event at attempt 1; run 2 delivers the task event and run 1's run event at its first flush, then its own run event, and the file's queue is empty;
  - a run without `run.notify` writes no `notify.json`;
  - an unreadable `notify.json` gives one warning, does not announce again a waiting task that the earlier report announced, and sends the run's new events;
  - a first run with no `notify.json` after a report that announced a waiting task and wrote a `notify.log` sends no task event, while a report without a `notify.log` seeds nothing;
  - a `notify.json` that the test replaced by a directory, so it can be neither read nor written: one `notify.json` warning, the run finishes with its usual outcomes and exit code, and the events of the run are still sent;
  - an interrupted run: a task blocks, the notifier holds on a marker while a flag exists, the test sends SIGTERM once the marker exists; exit 143, no run event, and `notify.json` still holds the blocked event; after the flag is removed the next run delivers the blocked event;
  - a run interrupted while its last send point sends its own run event: the report is `interrupted`, `lock.json` is gone, `notify.json` holds no run event, and the next run sends only its own run event.
- `tests/services/run-notify-outbox.test.ts` (new), on outboxes in memory with a fake clock and a fake send: `retryDelay` (30 s, 60 s … capped at 1 h); `dueEvents` with and without a run; replacement per task and per run event; rotation after a failure; a flush that stops after a failed save; `withdrawRun` giving back the replaced run event; pruning only the keys of finished tasks; 30 failed flushes in 30 runs a minute apart keep the event, and the 31st run's flush delivers it; `forgetStarted` forgets a `blocked` key and keeps an `unavailable` one; seeding skips `skipped` entries and reports without a `notify.log`, and a stageless seeded key matches an entry with a stage once and then holds its full key.
- `tests/services/run-notify-deliver.test.ts` (new), on a fixture repository with a written report and outbox: `deliverQueued` sends a due event and leaves no `lock.json`; with a `lock.json` present it sends nothing; with a failing notifier it records the attempt and still removes the lock, and once the backoff has passed and the notifier works it delivers the event; an interrupt during a held send leaves no `lock.json` (a child process started from a helper); a run directory where `lock.json` cannot be created gives a `lock` failure instead of an error; a notifier that makes `lock.json` unreadable gives a `lock` failure after its send instead of an error; a `notify.json` that the notifier replaces by a directory stops the delivery after that send with a `queue` failure; on macOS, a `notify.json` made immutable gives a `queue` failure at every check and sends nothing. A CLI test starts `ari run --all --watch` with a notifier that fails, makes the queued events due once the watch is idle, and sees `delivered 2 queued notification(s)` with no further report and no `lock.json` left.
- `tests/services/run-watch-notify.test.ts` (new), with `fakeWatch`: due notifications call `deliver` and start no pass while the signature is unchanged; with an `unavailable` report and notifications due on every check, the second pass starts only once 15 minutes have passed on the fake clock; nothing due, no `deliver`; the count line and each failure line once.
- `tests/cli/run-notify-docs.test.ts` (new): the documentation texts of AC-5.
- Helpers in `tests/helpers/run-notify.ts` and `tests/helpers/run-watch.ts`, and a small process helper for the delivery interrupt test under `tests/helpers/`.

**Docs.** `docs/reference.md`, `docs/design.md`, `README.md`, `SECURITY.md`, the package `AGENTS.md`.

**Left alone.**
- The event format (version 1).
- `sendEvent`'s process rules.
- The trust subject.
- The send points of a run.

## Risks and open questions
<!--
What could go wrong and what you could not settle; write None if nothing.
-->
**Duplicates.**
- **Risk:** at-least-once means a send that timed out after the consumer received it is sent again, and a process killed between a send and the write of `notify.json` sends that event again in the next run.
- **Mitigation:** each event carries its `run` and task fields, so a consumer can drop repeats. The outbox is written after every send. The reference says so.

**Stale events.**
- **Risk:** events queued while the notifier was broken are sent late, possibly days later; a run event of a run whose end was never delivered goes out at the next run's first flush, before that run's own; events queued while `run.notify` was later removed are sent when it is set again.
- **Mitigation:** a newer event for the same task replaces its queued one and a newer run event replaces the older one; the heading carries the attempt; the reference documents this, and a person can delete `notify.json` to drop them.

**The watch holds `lock.json`.**
- **Risk:** a person's `ari run --all` started during a watch delivery is refused with `RunInProgress`.
- **Mitigation:** a delivery stops at its first failure, so it holds the lock for at most one notify timeout plus the successful sends; the refusal names the watch's pid. A dead lock is never taken over by a delivery, and the watch reads `notify.json` without the lock only to decide whether a delivery is due.

**Noise from `skipped`.**
- **Risk:** announcing `skipped` adds events.
- **Mitigation:** keyed de-duplication, the setup rule above, and the `skippedRuns` block from the first task bound them to a few per task.

**Upgrade.** Seeding from the newest earlier report that sent something keeps today's "not sent again" on the first run after the upgrade. Tasks that such a report announced but whose send failed are treated as delivered once, exactly as ari 0.10 did. ari 0.10 ignores `notify.json`, so a clone that mixes versions only re-sends.

**Open questions.** None.
