---
title: "Deliver every run notification at least once"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/run-notify/**
  - packages/ariadne/src/services/run-queue/**
  - packages/ariadne/src/services/run-watch/**
  - packages/ariadne/src/services/run-workers.ts
  - packages/ariadne/src/services/run-ledger/notify-log.ts
  - packages/ariadne/tests/cli/run-notify.test.ts
  - packages/ariadne/tests/cli/run-notify-dedup.test.ts
  - packages/ariadne/tests/cli/run-notify-outbox.test.ts
  - packages/ariadne/tests/cli/run-notify-docs.test.ts
  - packages/ariadne/tests/services/run-notify-outbox.test.ts
  - packages/ariadne/tests/services/run-notify-deliver.test.ts
  - packages/ariadne/tests/services/run-watch-notify.test.ts
  - packages/ariadne/tests/helpers/**
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
  - packages/ariadne/README.md
  - packages/ariadne/AGENTS.md
  - SECURITY.md
  - .ari/designs/deliver-every-run-notification-at-least-once.md
lock:
  - packages/ariadne/tests/cli/run-notify-failures.test.ts
  - packages/ariadne/tests/cli/run-notify-trust.test.ts
  - packages/ariadne/tests/cli/run-notify-workers.test.ts
  - packages/ariadne/tests/cli/run-queue.test.ts
  - packages/ariadne/tests/cli/run-people.test.ts
  - packages/ariadne/tests/cli/run-watch-signals.test.ts
  - packages/ariadne/tests/services/run-watch.test.ts
  - packages/ariadne/tests/services/run-watch-refusals.test.ts
  - packages/ariadne/tests/cli/run-docs.test.ts
  - packages/ariadne/tests/cli/run-ledger-docs.test.ts
depends: [clean-up-only-the-run-s-own-worktrees]
criteria:
  - id: "AC-1"
    text: "With run.notify set, a task event is queued when the task's report entry differs in outcome, stage, reason or action from the last event this clone delivered or queued for it (for unavailable, in outcome or stage only), or when its agent loop started since an event that was not unavailable; every recorder of an announced entry backed by a lease fills its stage, so recovery and the queue build the same key; an unchanged entry in a later run is not sent again, a run.setup that fails the same way in two runs is announced once, and a task that stays unavailable is announced once and again when it is blocked; skipped is announced like the other outcomes; the recovery at run start queues an event whenever a recovered lease's entry changes, not only its state; in the notify-dedup scenario a task blocked again with a second question is delivered with the second question"
    checks: [notify-dedup]
  - id: "AC-2"
    text: "Queued events persist in <git common dir>/ari/run/notify.json (version 1, mode 0600, written atomically) until they are delivered or replaced: a flush sends the due events in order, stops at the first failure, counts that attempt and moves the failed event to the end of the queue; an event is due when it was never attempted, at the first flush of every later run, and otherwise once min(30 s x 2^(attempts-1), 1 h) has passed since its last attempt; a newer event for a task replaces its queued one and a newer run event replaces older queued run events, so the queue holds at most one event per task and one run event, and no event is dropped for its number of attempts or its age; in the notify-lost scenario the event whose send failed in the first run is delivered by the second run, and an event whose send fails in 30 runs a minute apart is still queued and is delivered by the first run whose send succeeds"
    checks: [notify-outbox]
  - id: "AC-3"
    text: "A missing or unreadable notify.json is seeded with the announced entries, other than skipped, of the newest earlier report whose run wrote a notify.log, so the first run after an upgrade or a corruption sends nothing that was announced before, and an unreadable one also adds one report warning; a notify.json that cannot be read or written never fails the run: ari adds one warning and keeps the queue in memory for that run; a failure, a timeout, a trust refusal or a command that cannot start still adds at most one warning per cause and never changes a task outcome, the report state or the exit code; a run without run.notify writes no notify.json; an interrupted run sends nothing after the signal and no run event, and the next run delivers the events it had queued"
    checks: [notify-outbox, unchanged]
  - id: "AC-4"
    text: "Between passes, ari run --all --watch delivers the queued notifications that are due by the schedule of AC-2 itself instead of starting a pass: only while no lock.json exists, it creates lock.json for its own process, sends the due events from notify.json, writes notify.json and removes lock.json again, also when it is interrupted, and logs how many it delivered and each failure cause once; due notifications never start a pass, so an unavailable lease is not retried before its 15 minutes and a skipped lease is not resumed because of them; a notification that failed while the watch had nothing else to do is delivered once the notifier works again"
    checks: [notify-watch]
  - id: "AC-5"
    text: "docs/reference.md describes the de-duplication key, the announced outcomes including skipped, notify.json and its fields, the retry schedule, that nothing is dropped, and the watch's own delivery under lock.json, lists notify.json among the run state files and no longer says that the watch never takes the lock; docs/design.md, SECURITY.md and README.md describe the delivery guarantee and what notify.json stores; the new documentation test asserts these texts; the earlier tasks' tests, the locked notify, queue and watch suites pass unchanged and the command drift test passes"
    checks: [earlier, unchanged, docs]
checks:
  notify-dedup:
    run: bun test packages/ariadne/tests/cli/run-notify.test.ts packages/ariadne/tests/cli/run-notify-dedup.test.ts --timeout 30000
    expect: pass
    timeout: 600
  notify-outbox:
    run: bun test packages/ariadne/tests/cli/run-notify-outbox.test.ts packages/ariadne/tests/services/run-notify-outbox.test.ts --timeout 30000
    expect: pass
    timeout: 600
  notify-watch:
    run: bun test packages/ariadne/tests/services/run-watch-notify.test.ts packages/ariadne/tests/services/run-notify-deliver.test.ts --timeout 30000
    expect: pass
    timeout: 300
  earlier:
    run: bun test packages/ariadne/tests/cli/run-resume.test.ts packages/ariadne/tests/cli/run-resume-setup.test.ts packages/ariadne/tests/cli/run-resume-waits.test.ts packages/ariadne/tests/cli/run-resume-verify.test.ts packages/ariadne/tests/cli/workers-resume.test.ts packages/ariadne/tests/cli/run-isolation.test.ts packages/ariadne/tests/cli/run-isolation-recovery.test.ts packages/ariadne/tests/cli/run-interrupt.test.ts packages/ariadne/tests/services/run-watch-backoff.test.ts packages/ariadne/tests/cli/run-worktree-cleanup.test.ts packages/ariadne/tests/cli/run-resume-docs.test.ts packages/ariadne/tests/cli/run-isolation-docs.test.ts packages/ariadne/tests/cli/run-cleanup-docs.test.ts --timeout 30000
    expect: pass
    timeout: 1500
  unchanged:
    run: bun test packages/ariadne/tests/cli/run-notify-failures.test.ts packages/ariadne/tests/cli/run-notify-trust.test.ts packages/ariadne/tests/cli/run-notify-workers.test.ts packages/ariadne/tests/cli/run-queue.test.ts packages/ariadne/tests/cli/run-people.test.ts packages/ariadne/tests/cli/run-watch-signals.test.ts packages/ariadne/tests/services/run-watch.test.ts packages/ariadne/tests/services/run-watch-refusals.test.ts --timeout 30000
    expect: pass
    timeout: 900
  docs:
    run: bun test packages/ariadne/tests/cli/run-notify-docs.test.ts packages/ariadne/tests/cli/run-docs.test.ts packages/ariadne/tests/cli/run-ledger-docs.test.ts packages/ariadne/tests/cli/command-drift.test.ts --timeout 30000
    expect: pass
    timeout: 300
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
`run.notify` tells a person when an unattended run needs them, but two defects in `run-notify/notifier.ts` lose messages. First, de-duplication compares the outcome only, against the newest earlier report (`earlier.get(entry.id) === entry.outcome`). A task blocked again with a new question, waiting at a later stage or failing integration for a new reason is never sent. Second, the events live only in memory: a notify command that fails once adds a warning, and its events are gone. `skipped` is never announced, although a skipped task often needs a person.

This task keys de-duplication on (outcome, stage, reason, action) with the stage filled the same way everywhere, keeps a persisted outbox in `run/notify.json` that retries failed events on a capped backoff across runs and never drops one, announces `skipped`, and lets `--watch` deliver due notifications itself under `lock.json` instead of starting a pass.

Verify with the converted reproductions: a second question for the same task is delivered; an event whose send failed in one run is delivered by the next, also after 30 failed runs and after an interrupted run. The outbox unit tests pin the schedule and the replacement with a fake clock, the watch tests show that due notifications start no pass, and the locked notify suites still see one warning per cause and the same events.
