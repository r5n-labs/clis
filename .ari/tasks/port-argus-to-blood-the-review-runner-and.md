---
title: "Port argus to Blood: the review runner and its signals"
pack: "basic"
priority: "high"
labels: ["blood-port", "argus"]
scope:
  - argus/**
lock:
  - packages/**
  - clikit/**
  - atlas/**
  - sisyphus/**
  - argus/native/tree-sitter/**
  - argus/native/tree-sitter-typescript/**
  - argus/native/tree-sitter-gdscript/**
  - argus/native/tree-sitter-godot-resource/**
  - argus/native/syntax.c
  - argus/src/domain/syntax/**
  - argus/src/domain/source/**
depends: []
criteria:
  - id: "AC-1"
    text: "Pending questions are packed into the requests that TypeScript makes, in the same order and with the same request ids, and a context is encoded and hashed once however many questions share it"
    checks: [runner, recordings]
  - id: "AC-2"
    text: "Receipts, evaluations and their order are byte-identical to those of TypeScript, and each version recovers the answered requests of the other without asking again"
    checks: [runner, recordings]
  - id: "AC-3"
    text: "At most as many requests as asked for run at a time, completions are saved in the order in which they arrive, the first failure starts no further batch while those under way are still saved, and it is the failure that the run reports, for random scenarios on a virtual clock"
    checks: [runner, recordings]
  - id: "AC-4"
    text: "A session selects initial and follow-up requests within both limits as TypeScript does, and refreshes the plan between the two phases through a function that it is given"
    checks: [runner, recordings]
  - id: "AC-5"
    text: "Progress on stderr is the text of TypeScript, on a terminal and redirected"
    checks: [runner, recordings]
  - id: "AC-6"
    text: "SIGINT and SIGTERM release run.lock when this process still owns it, end the requests that run, save the answers that have arrived and end the process by that signal without a word; they are handled before the lock file exists and no longer once it is released or refused"
    checks: [signals]
  - id: "AC-7"
    text: "Everything ported before still passes, and the Blood code passes the type check and lint with no finding"
    checks: [all, blood]
  - id: "AC-8"
    text: "argus/AGENTS.md describes the runner and the signals, and argus/docs/changes-from-ts.md lists every deliberate difference and no longer calls the signals unfinished"
    checks: [guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  runner:
    run: "sh argus/scripts/test.sh -k runner:"
    expect: pass
    timeout: 900
  signals:
    run: "sh argus/scripts/test.sh -k signals:"
    expect: pass
    timeout: 900
  recordings:
    run: "for name in runner-batches runner-receipts runner-runs runner-sessions runner-progress; do test -s argus/fixtures/typescript/$name.txt || exit 1; done; ! grep -rn 'packages/argus' argus/src --include=*_tests.blood"
    expect: pass
    timeout: 30
  all:
    run: sh argus/scripts/test.sh
    expect: pass
    timeout: 1800
  guides:
    run: "grep -q '## Review runs' argus/AGENTS.md && ! grep -q 'For the model-runner slice' argus/AGENTS.md && ! grep -q 'Not finished yet: the cache lock' argus/docs/changes-from-ts.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
The runner takes the questions of a plan that have no answer yet, packs them into requests, has them answered and saves every answer at once. This task ports it with everything around it: batching, receipts, the session with its follow-up requests, the progress on stderr, and what happens when a signal ends argus. The planner comes later, so a session is given the function that refreshes its plan.

## An answer that was paid for

Everything runs in the one loop of `next_call_event`. When it gives an answer, the runner writes the receipt with the answer, then the evaluations through their journal, then the final receipt, before it looks at anything else. A process that is killed in between leaves a receipt from which the next run, of either version, takes the answer.

## Signals

A handler in C (`native/signals.c`) is registered before the lock file exists. It uses only calls that a signal handler may use: it kills the process groups of the running curl children, deletes the lock files that still name this process, puts back the default action and raises the signal again.

- Why not `std.sys.Signals`: it hands signals to code that asks for them. While argus parses a large project, or waits for a git that hangs, nobody would ask, and SIGTERM would do nothing.
- A signal must not arrive between an answer and its receipt, or while the lock is being written: a lock without an owner blocks every later run. Such stretches are held (`EndSignals.hold`), and the runner is held from its start to its end. It lets a waiting signal in at one place, after it has saved every answer that has arrived and before it starts another request or rests, which is every ten milliseconds.
- A child between `fork` and `exec` still has the handler, so the handler does nothing but die in a process that did not register it.
- SIGHUP and SIGQUIT get the same treatment, unless they are ignored: curl runs in a process group of its own, so closing the terminal would not end it. TypeScript left the lock behind there; this is a deliberate difference.
- Nothing can act on SIGKILL. The lock then stays and is replaced as stale, and a curl child ends at its own limit of 60 seconds.

## The id of a request

`RequestBatch` loses its field `id`. TypeScript computes it when it is first read, and a test pins that only requests that are sent get one; here the runner asks `batch_request_id` for it.

Verify with `sh argus/scripts/test.sh -k runner:` and `-k signals:`; `sh argus/scripts/record.sh <checkout> -k runner:` compares with TypeScript again. No test reaches a provider.
