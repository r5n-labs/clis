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
- `queue.ts` creates the notifier with `runNotifier({ clock, config, paths, report, root })`.
- `drive.ts` `record` calls `taskEntered` for every report entry. `record` is synchronous and is also called from synchronous places (`adopt`, `skipInvalid`, `refreshTotals`).
- Entries carry `stage: null` from `entryOf` unless the recorder adds `stageOf`: `settleState`, `startRunning`, `unavailable`, `startChild` and the listing do; `loopFailure`, `workerFailure`, `crashed`, `integrationFailure`, `waitForTrust` and the earlier task's boundary and `skipLoop` do not yet. `adoption.ts` `announceRecovered` always adds `stageOf`.
- `OUTCOMES` maps both `creating` and `running` leases to the outcome `running`, so `startNew`'s first entry looks like a started loop.
- `adoption.ts` `announceRecovered` calls `taskEntered` for leases whose state changed in recovery, and for `integrated` after a clean-up.
- `finish` calls `runEnded` after the final state is set, then `flush`, then adds `warnings()` to the report.
- Flush points:
  - the top of every one-worker pass;
  - after each candidate start;
  - before the supervisor waits;
  - in `finish`.
- An interrupted run sends no run event. The earlier task makes `finish` and `flush` send nothing after a signal, and `runTrustedProcess` already parks after a send that the signal ended.
- Each send is `run-notify/send.ts` `sendEvent`: a trusted, reaped process with a timeout, output appended to `run/logs/<run>/notify.log` (mode 0600). It returns a `NotifyFailure` with a cause of `trust`, `start`, `exit`, `timeout` or `error`.
- `NotifyEvent` is version 1 and its fields are documented. Adding a field would change a format that consumers parse, so this design keeps the event as it is.

**Run state and writers.**
- Run state lives under `<git common dir>/ari/run/` (`run-queue/paths.ts`). Only the process that holds `lock.json` runs the queue and its notifier, so one writer at a time is guaranteed. `takeRunLock` publishes `lock.json` exclusively when there is none.
- `store.ts` `writeAtomically` is the atomic writer.
- Lease and report files are parsed with the `domain/validate` readers, which wrap banditypes.
- Run logs beyond the newest 20 runs are pruned (`run-ledger/retention.ts`); a new run id creates a new log directory.

**Watch.**
- `run-watch/loop.ts` starts a pass on a signature change, an `unavailable` retry after 15 minutes or a backoff retry (from the earlier task). Every pass is a full `ari run --all`, which retries `unavailable` leases, resumes `skipped` ones and takes up `integration` leases. Its dependencies are injected (`WatchDeps`), and `tests/helpers/run-watch.ts` `fakeWatch` drives them with a fake clock.
- The reference says today that the watch itself never takes `lock.json`.

**Existing tests.**
- `tests/cli/run-notify.test.ts` pins that a skipped task is not announced. This task changes that test.
- `run-notify-failures.test.ts`, `run-notify-trust.test.ts` and `run-notify-workers.test.ts` pin one warning per cause, an unchanged outcome, state and exit code, and the event order with workers. They are locked.

**Committed knowledge consulted:**
- `ari-covers-the-run-loop-task`: notifications when a run needs a person are one of the gaps this area closes. There is no daemon and no database, so the outbox is one JSON file in the run directory, and the watch's own delivery holds the existing run lock.
- `no-source-or-test-file-may`: the outbox gets its own module beside the notifier.
- `spend-agents-last-run-bun-check`: the two reproductions become regression tests that fail on `develop`.

## Options
<!--
Two or more ways to solve the problem, each with what it costs.
-->
**De-duplication.**
- **A. Hash the whole event.** The `run` field changes every run, so every waiting task would be re-sent every run.
- **B. Key on (outcome, stage, reason, action)**, with the stage filled by every recorder, reset when the task's agent loop starts. It costs one comparison and a few `stageOf` calls, and it catches every new question, stage or cause without repeating unchanged ones. `unavailable` keys on (outcome, stage) only, because its reason names a log of the run.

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
The file is `notifyOutboxPath(paths)`, which is `join(paths.run, "notify.json")`, added to `run-queue/paths.ts`. Its format:

```json
{
  "version": 1,
  "delivered": { "<task id>": { "outcome": "waiting", "stage": "design", "reason": "…", "action": { "cwd": "…", "command": "…" } } },
  "pending": [ { "event": { "version": 1, "kind": "task", "…": "…" }, "attempts": 0, "lastAttempt": null, "lastRun": null } ]
}
```

- `readOutbox(paths, run)` parses the file with the `domain/validate` readers. `NotifyEvent` gets a reader beside it in `events.ts`. It never throws:
  - a missing file returns a seeded outbox;
  - a file that cannot be read or parsed returns the same seeded outbox and the warning `run/notify.json cannot be read (<cause>); ari starts a new queue of notifications`.
- Seeding: `delivered` holds the keys of the announced entries, `skipped` excepted, of the newest earlier report whose run directory holds a `notify.log`, that is, a run in which ari sent at least one event. Without such a report `delivered` is empty.
- `writeOutbox(paths, outbox)` writes atomically with mode 0600 and returns a warning instead of throwing when the write fails.
- `entryKey(entry)` returns `{ outcome, stage, reason, action }`, or `{ outcome, stage }` for `unavailable`, compared with `stableStringify`.
- `retryDelay(n) = Math.min(NOTIFY_RETRY_BASE_MS * 2 ** (n - 1), NOTIFY_RETRY_CAP_MS)`, with base 30 000 and cap 3 600 000.
- `dueEvents(outbox, now, run)` returns the pending events with `attempts === 0`, or with `lastRun !== run` when `run` is not null, or with `now - lastAttempt >= retryDelay(attempts)`.
- `flushOutbox(outbox, send, now, run)` is the one flush, shared by the notifier and the watch. It works through `dueEvents` in order:
  1. If `isInterrupted()`, it stops.
  2. It calls `send(event, heading)`, where the heading is `[ari] <now> task <id> <outcome>` or `run <state>`, plus ` (attempt <n>)` from the second attempt on.
  3. On success, it removes the event and sets `delivered[id]` for a task event.
  4. On a failure it increments `attempts`, sets `lastAttempt = now` and `lastRun = run`, moves the event to the end of the queue, returns the failure and stops.
- `notificationsDue(paths, now)` is for the watch. It reads the file without seeding and is true when `dueEvents(outbox, now, null)` is not empty. An unreadable or missing file is not due.

### `run-notify/notifier.ts`
The notifier keeps `outbox`, `lastKey: Map<id, string>` for this run, the `failures` map and one persistence warning.

`taskEntered(entry)`:
1. If the outcome is not announced, return.
2. If `lastKey.get(id)` equals the entry's key, return; otherwise store it.
3. If `delivered[id]` or the task's pending event already has this key, return.
4. Otherwise replace the task's pending event with `{ event: taskEvent(report, entry), attempts: 0, lastAttempt: null, lastRun: null }` and persist.

`taskStarted(id)` is new. `drive.ts` `startRunning` calls it when it marks a lease `running` for its agent loop; the `creating` entry of `startNew` does not. It deletes `lastKey[id]`, the task's pending event and `delivered[id]` (the last two only when they are not `unavailable`), then persists. A task that blocks again with the same question after an answer is therefore announced again, while a run.setup that keeps failing the same way, which never starts a loop, is not.

`runEnded()` replaces every pending run event with the new one. It also prunes `delivered` to the ids in `report.tasks`; the listing has added every lease by then.

`flush()` calls `flushOutbox` with `sendEvent`, adds the failure's warning per cause as today, and persists.

Persisting goes through `writeOutbox`. The notifier keeps one `notify.json` warning per run, the first problem of reading or writing the file, adds it to `warnings()`, and goes on with the in-memory queue for the rest of the run. A run without `run.notify` keeps the `SILENT` notifier and never touches the file. `ANNOUNCED_OUTCOMES` gains `skipped`.

### Stage on every announced entry
A helper `recordWithStage(queue, entry)` in `drive.ts` fills `stage` with `stageOf(worktree, id)` for an entry with a worktree and records it. `loopFailure`, `workerFailure`, `integrationFailure`, `waitForTrust`, the earlier task's `skipLoop` and boundary, and `run-workers.ts` `crashed` use it, so the stage is the same whether the queue or recovery builds the key. Bare entries keep `stage: null`.

### Recovery announcements
`adoption.ts` `announceRecovered` calls `taskEntered` for a recovered lease's entry whenever the lease exists after recovery, not only when its state changed. Key de-duplication drops the unchanged ones. The clean-up case keeps its `integrated` entry.

### Watch delivery
- `run-queue/lock.ts` exports `takeFreeRunLock(paths, fields): boolean`, which publishes `lock.json` exclusively and returns `false` when any lock exists, live or dead; a dead one is left for the next pass to take over and report.
- `run-notify/outbox.ts` exports `deliverQueued({ config, root, paths, clock })`:
  1. It picks the newest report's run id as `run`; without a report it does nothing. The id names `lock.json`'s run and the `notify.log` that the sends append to, so no new log directory is created.
  2. It calls `takeFreeRunLock` with this process's pid and start token; when that fails it does nothing.
  3. It registers an interrupt clean-up that releases the lock.
  4. It reads the outbox, calls `flushOutbox(outbox, send, now, null)`, writes the outbox, releases the lock and the clean-up, and returns `{ delivered, failures }`.
- `run-watch/watch.ts` passes `WatchDeps.notificationsDue = () => config.run.notify !== undefined && notificationsDue(paths, Date.now())` and `WatchDeps.deliver = () => deliverQueued(...)`, using the configuration that `settings` already reads.
- `loop.ts`: when `nextCause` returns `null`, the loop calls `deliver()` if `notificationsDue()`, logs `delivered <n> queued notification(s)` and each failure cause once, and then waits as before. Due notifications never become a cause for a pass.
- `fakeWatch` gets defaults of `() => false` and a recording `deliver`, and setters.

### Docs
- **reference.md:**
  - Notifications: the key, `skipped` announced, `notify.json` with its fields and schedule, that nothing is dropped and a person may delete the file, the watch's delivery, and that delivery is at least once, so a consumer may see an event twice when a send timed out after delivering;
  - the run-state file list;
  - the Watching section: the watch takes `lock.json` only to deliver queued notifications between passes, and only when no lock exists.
- **design.md:** the Notifications section.
- **SECURITY.md:** `notify.json` holds the same untrusted reasons and absolute paths as the events, with mode 0600, in the git directory.
- **README.md:** the guarantee, in one sentence.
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
- `run-notify/outbox.ts` (new): the file, the schedule, `flushOutbox`, `notificationsDue` and `deliverQueued`.
- `run-notify/notifier.ts`: the key, `taskStarted`, the persisted queue.
- `run-notify/events.ts`: `skipped`, the key and the event reader.
- `run-queue/paths.ts`: `notifyOutboxPath`.
- `run-queue/lock.ts`: `takeFreeRunLock`.
- `run-queue/drive.ts`: `recordWithStage` and the `taskStarted` call in `startRunning`.
- `run-queue/adoption.ts`: `announceRecovered`.
- `run-queue/queue.ts`: only if the outbox warning must join `report.warnings` before `finish`.
- `run-workers.ts`: `crashed` records with the stage.
- `run-watch/watch.ts` and `run-watch/loop.ts`: `notificationsDue` and `deliver`.
- `run-ledger/notify-log.ts`: only if the heading needs the attempt.

**Tests.**
- `tests/cli/run-notify.test.ts` (modified): the first test now expects the `s skipped` event in run 1, and still only the run event in run 2.
- `tests/cli/run-notify-dedup.test.ts` (new):
  - the notify-dedup conversion (both questions delivered, in order);
  - a waiting task left untouched for two runs, announced once;
  - a task that goes from `integration` with one reason to `integration` with another, announced twice;
  - a `run.setup` that fails the same way in two runs, whose bare `skipped` is announced once;
  - a task skipped by its loop and not resumed in the next run (its configuration still broken), announced once across both runs, which pins the stage that recovery and the queue fill alike;
  - a task whose agent exits 3 in two runs: one `unavailable` event, then one `blocked` event.
- `tests/cli/run-notify-outbox.test.ts` (new):
  - the notify-lost conversion, with a notifier that fails while a flag file exists: run 1 warns once and leaves `notify.json` with the task event at attempt 1 and mode 0600; run 2 delivers it, then its own run event, and the file's queue is empty;
  - a run without `run.notify` writes no `notify.json`;
  - an unreadable `notify.json` gives one warning, does not announce again a waiting task that the earlier report announced, and sends the run's new events;
  - a first run with no `notify.json` after a report that announced a waiting task (and wrote a `notify.log`) sends no task event, while a report without a `notify.log` seeds nothing;
  - a `notify.json` that the test replaced by a directory, so it can be neither read nor written: one `notify.json` warning, the run finishes with its usual outcomes and exit code, and the events of the run are still sent;
  - an interrupted run: a task blocks, the notifier holds on a marker while a flag exists, the test sends SIGTERM once the marker exists; exit 143, no run event, and `notify.json` still holds the blocked event; after the flag is removed the next run delivers the blocked event.
- `tests/services/run-notify-outbox.test.ts` (new), with a fake clock: `retryDelay` (30 s, 60 s … capped at 1 h); `dueEvents` with and without a run; replacement per task and per run event; rotation after a failure; 30 failed flushes in 30 runs a minute apart keep the event, and the 31st run's flush delivers it; `taskStarted` forgets a `blocked` key and keeps an `unavailable` one; seeding skips `skipped` entries and reports without a `notify.log`.
- `tests/services/run-notify-deliver.test.ts` (new), on a fixture repository: `deliverQueued` sends a due event and leaves no `lock.json`; with a `lock.json` present it sends nothing; with a failing notifier it records the attempt and still removes the lock.
- `tests/services/run-watch-notify.test.ts` (new), with `fakeWatch`: due notifications call `deliver` and start no pass while the signature is unchanged; with an `unavailable` report and notifications due on every check, the second pass starts only once 15 minutes have passed on the fake clock; nothing due, no `deliver`.
- `tests/cli/run-notify-docs.test.ts` (new): the documentation texts of AC-5.
- Helpers in `tests/helpers/run-notify.ts` and `tests/helpers/run-watch.ts`.

**Docs.** `docs/reference.md`, `docs/design.md`, `README.md`, `SECURITY.md`.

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
- **Risk:** at-least-once means a send that timed out after the consumer received it is sent again.
- **Mitigation:** each event carries its `run` and task fields, so a consumer can drop repeats. The reference says so.

**Stale events.**
- **Risk:** events queued while the notifier was broken are sent late, possibly days later, and events queued while `run.notify` was later removed are sent when it is set again.
- **Mitigation:** a newer event for the same task replaces its queued one, and a task that starts its loop again forgets its queued event; the heading carries the attempt; the reference documents this, and a person can delete `notify.json` to drop them.

**The watch holds `lock.json`.**
- **Risk:** a person's `ari run --all` started during a watch delivery is refused with `RunInProgress`.
- **Mitigation:** a delivery stops at its first failure, so it holds the lock for at most one notify timeout plus the successful sends; the refusal names the watch's pid and is retried by the next run. A dead lock is never taken over by a delivery.

**Noise from `skipped`.**
- **Risk:** announcing `skipped` adds events.
- **Mitigation:** keyed de-duplication, the setup rule above, and the `skippedRuns` block from the first task bound them to a few per task.

**Upgrade.** Seeding from the newest earlier report that sent something keeps today's "not sent again" on the first run after the upgrade. Tasks that such a report announced but whose send failed are treated as delivered once, exactly as ari 0.10 did.

**Open questions.** None.
