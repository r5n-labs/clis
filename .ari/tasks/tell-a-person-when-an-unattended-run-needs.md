---
title: "Tell a person when an unattended run needs them"
pack: "autonomous"
scope:
  - packages/ariadne/src/services/run-queue/**
  - packages/ariadne/src/services/run-notify/**
  - packages/ariadne/src/services/run-workers.ts
  - packages/ariadne/src/services/agent-process.ts
  - packages/ariadne/src/services/run-ledger/**
  - packages/ariadne/src/services/trust/subject.ts
  - packages/ariadne/src/domain/agents-config.ts
  - packages/ariadne/src/domain/config.ts
  - packages/ariadne/src/domain/types.ts
  - packages/ariadne/tests/cli/run-notify*.test.ts
  - packages/ariadne/tests/services/trust.test.ts
  - packages/ariadne/tests/domain/config.test.ts
  - packages/ariadne/tests/helpers/**
  - packages/ariadne/docs/reference.md
  - packages/ariadne/docs/design.md
  - packages/ariadne/README.md
  - SECURITY.md
lock:
  - packages/ariadne/tests/cli/run-queue.test.ts
  - packages/ariadne/tests/cli/workers-integration.test.ts
depends: []
criteria:
  - id: "AC-1"
    text: "With run.notify set, ari run --all runs its command once each time a task enters waiting, blocked, integration, leftover or unavailable, or is integrated, whether record() or the recovery at run start moved it there, and once when the run ends finished or failed; each process gets one JSON event on stdin (version, kind, run, root, branch, and either the task's id, outcome, stage, reason, action, worktree and design, or the run's state, reason and outcome counts); an event whose task and outcome match the newest earlier run's report is not sent again, and skipped is never announced"
    checks: [notify-events]
  - id: "AC-2"
    text: "The notify process starts in the main checkout with the event on stdin, the minimal base environment plus the variables that run.notify.env names (naming ARI_RUN or a git location variable is a configuration error), in its own process group that is reaped after it exits or after run.notify.timeoutSeconds (default 10, 1 to 60); its output is appended to run/logs/<run>/notify.log (mode 0600) and its launches never enter the turns file; a failure, a timeout, a trust refusal or a command that cannot start adds at most one report warning per distinct cause, never prompts, and never changes a task outcome, the report state or the exit code"
    checks: [notify-failures]
  - id: "AC-3"
    text: "run.notify is absent from the parsed configuration and from the trust subject unless set, so the digest of a configuration without it is unchanged; a configuration that sets or changes it refuses with ConfigNotTrusted before the run takes its lock until a person trusts it, and the trust prompt lists it with its environment"
    checks: [trust]
  - id: "AC-4"
    text: "Queued events are sent at the top of every pass of the one-worker loop, after each candidate start, before the supervisor waits for its next worker event, and in finish after the final state is set and before the report is saved, so no event waits behind an agent turn, with one worker and with parallel workers; an interrupted run sends no run-ended event"
    checks: [notify-events, notify-workers, queue-unchanged]
  - id: "AC-5"
    text: "docs/reference.md documents run.notify, every event field and the send points; docs/design.md and SECURITY.md say what the event carries (untrusted reasons, absolute paths), that run.notify is in the trust record and where its log lives; the command drift test passes"
    checks: [notify-events, drift]
checks:
  notify-events:
    run: bun test packages/ariadne/tests/cli/run-notify.test.ts --timeout 30000
    expect: pass
    timeout: 300
  notify-failures:
    run: bun test packages/ariadne/tests/cli/run-notify-failures.test.ts --timeout 30000
    expect: pass
    timeout: 300
  notify-workers:
    run: bun test packages/ariadne/tests/cli/run-notify-workers.test.ts --timeout 30000
    expect: pass
    timeout: 300
  trust:
    run: bun test packages/ariadne/tests/services/trust.test.ts packages/ariadne/tests/cli/run-notify-trust.test.ts packages/ariadne/tests/domain/config.test.ts --timeout 30000
    expect: pass
    timeout: 300
  queue-unchanged:
    run: bun test packages/ariadne/tests/cli/run-queue.test.ts packages/ariadne/tests/cli/workers-integration.test.ts --timeout 30000
    expect: pass
    timeout: 600
  drift:
    run: bun test packages/ariadne/tests/cli/command-drift.test.ts --timeout 30000
    expect: pass
    timeout: 300
invariants:
  - bun check
  - bun biome check packages/ariadne
  - bun run lint:size
budget:
  attempts: 4
---
An unattended run that reaches a design approval, a blocked question or an integration conflict only says so in its report. Nobody learns of it until they look. `run.notify` names a command that ari runs with a JSON event on stdin whenever a task needs a person or the run ends, so a desktop notification, a chat message or a script can tell them at once.

Verify with a notify command that appends its stdin to a file: run a queue whose task waits for a design approval and read one `task` event with the person's action, then one `run` event; run the queue again unchanged and read only the second `run` event.
