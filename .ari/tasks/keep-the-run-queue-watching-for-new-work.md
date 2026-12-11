---
title: "Keep the run queue watching for new work"
pack: "autonomous"
scope:
  - packages/ariadne/src/commands/run.ts
  - packages/ariadne/src/commands/run-render.ts
  - packages/ariadne/src/services/run-watch/**
  - packages/ariadne/src/services/run-worker-process.ts
  - packages/ariadne/src/domain/config.ts
  - packages/ariadne/src/domain/types.ts
  - packages/ariadne/tests/cli/run-watch*.test.ts
  - packages/ariadne/tests/services/run-watch*.test.ts
  - packages/ariadne/tests/domain/config.test.ts
  - packages/ariadne/tests/helpers/run-watch*.ts
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
  - packages/ariadne/README.md
lock:
  - packages/ariadne/tests/cli/run-queue.test.ts
  - packages/ariadne/tests/cli/run-recovery.test.ts
  - packages/ariadne/tests/cli/workers-integration.test.ts
  - packages/ariadne/tests/cli/run-docs.test.ts
depends: []
criteria:
  - id: "AC-1"
    text: "ari run --all --watch runs each pass as a child process of the same executable (ari run --all --json, with the runtime flags it was started with) and holds no run lock and owns no lease itself, so between passes every lease names a dead owner and a person's own ari run --all or ari run --task recovers it exactly as after any finished run"
    checks: [watch-passes, queue-unchanged]
  - id: "AC-2"
    text: "After a pass, the watch starts the next one only when its signature changes: the launch HEAD (or, while the last report said diverged, the merge base of HEAD and run.branch), the commit of run.branch, the bytes of every lease file, the active-task pointer of every worktree, and for every leased worktree that exists its HEAD, its task branch, its .ari/config.json, its .ari/packs, the leased task's contract and record and whether its trust record matches, with an explicit marker for each file or worktree that is missing; unavailable tasks alone start a pass only 15 minutes after the pass that left them; an unchanged state starts no child and writes no report"
    checks: [watch-passes]
  - id: "AC-3"
    text: "A pass whose child exits with an error document tagged RunConfigUncommitted, InvalidConfig, RunBranchUnusable, RunWorktreesLocation, ConfigNotTrusted or RunInProgress, or whose report has state failed, makes the watch wait one interval and try again, with one stderr line each time the cause changes, and three failed reports in a row end it with exit 1; a pass whose report says the queue stopped (state finished with a non-null reason) ends it with exit 1; any other error document (RunInTaskWorktree, usage) ends it with that document's exit code; InsideRun is refused once, before the first pass"
    checks: [watch-refusals]
  - id: "AC-4"
    text: "The watch registers one interrupt handler for its whole life: a signal during a pass forwards SIGTERM to the child, waits for it as the worker supervisor does and exits with the signal's code, and a signal between passes cancels the wait and exits with the signal's code; neither prints a result document; a watch that ends otherwise prints exactly one result document (the run ids of its passes, why it ended and the last pass's report), and a refusal that ends it prints the framework's error document"
    checks: [watch-signals]
  - id: "AC-5"
    text: "--interval <seconds> (5 to 3600) and run.watchIntervalSeconds (default 60, outside the trust subject and the frozen gates) set the poll period; --watch without --all, --interval without --watch, --report with either, and an out-of-range interval are usage errors with exit 2; the watch prints one stderr line when each pass starts and one when it goes idle"
    checks: [watch-usage]
  - id: "AC-6"
    text: "docs/reference.md and docs/design.md describe the watch, including that every pass is an ordinary run, that a foreground watch is not a daemon, that unrelated passes also retry unavailable tasks, and that only the newest 20 reports are kept; the command drift test passes"
    checks: [drift, docs-pinned]
checks:
  watch-passes:
    run: bun test packages/ariadne/tests/services/run-watch.test.ts --timeout 30000
    expect: pass
    timeout: 300
  queue-unchanged:
    run: bun test packages/ariadne/tests/cli/run-queue.test.ts packages/ariadne/tests/cli/run-recovery.test.ts packages/ariadne/tests/cli/workers-integration.test.ts --timeout 30000
    expect: pass
    timeout: 600
  watch-refusals:
    run: bun test packages/ariadne/tests/services/run-watch-refusals.test.ts --timeout 30000
    expect: pass
    timeout: 300
  watch-signals:
    run: bun test packages/ariadne/tests/cli/run-watch-signals.test.ts --timeout 30000
    expect: pass
    timeout: 300
  watch-usage:
    run: bun test packages/ariadne/tests/cli/run-watch-usage.test.ts packages/ariadne/tests/domain/config.test.ts --timeout 30000
    expect: pass
    timeout: 300
  drift:
    run: bun test packages/ariadne/tests/cli/command-drift.test.ts --timeout 30000
    expect: pass
    timeout: 300
  docs-pinned:
    run: bun test packages/ariadne/tests/cli/run-docs.test.ts --timeout 30000
    expect: pass
    timeout: 300
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
`ari run --all` drains the queue once and exits, so unattended work stops as soon as the ready tasks run out. A person who commits new contracts, approves a waiting design or answers a blocked task has to start the queue again by hand. `--watch` keeps the queue alive: it runs each pass as an ordinary `ari run --all` child process and, between passes, polls a cheap signature of everything that could give a pass work.

Verify in a fixture with a stub agent: `ari run --all --watch --interval 5`, commit a new ready task on the launch branch and see a second pass pick it up; leave everything unchanged and see no new report; start a plain `ari run --all` between passes and see it run without waiting on the watch.
