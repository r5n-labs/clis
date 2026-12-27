---
title: "The workers of ari run in Blood"
pack: "basic"
labels: ["blood-port", "ariadne"]
scope: ["ariadne/**"]
lock:
  - packages/**
  - clikit/**
  - atlas/**
  - sisyphus/**
  - hydra/**
  - argus/**
depends: []
criteria:
  - id: "AC-1"
    text: "With --workers 2 or more ari run --all works on that many tasks at once, each in an ari process of its own, never on two whose scopes and locks meet, and starts the next one as soon as a place is free; what it prints, exits with and leaves in git and below .git/ari/run is what TypeScript leaves"
    checks: [worker]
  - id: "AC-2"
    text: "A worker that ends without a result stops its own task and no other: the run stops the agent that it left, never signals a process that it cannot prove to be its own, and the next run goes on with the task"
    checks: [worker]
  - id: "AC-3"
    text: "The worker of a run that died goes on, a second run waits for it and takes its task back, and a person's ari run in that worktree is refused meanwhile"
    checks: [worker]
  - id: "AC-4"
    text: "A signal, and a failure of the run itself, ends every worker and its agent before ari ends; no worker starts after it, and the next run goes on with every task"
    checks: [worker]
  - id: "AC-5"
    text: "A run with one worker does what it did before"
    checks: [queue]
  - id: "AC-6"
    text: "The Blood code passes the type check and lint with no finding"
    checks: [blood]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  worker:
    run: "sh ariadne/scripts/test.sh -k worker:"
    expect: pass
    timeout: 1800
  queue:
    run: "sh ariadne/scripts/test.sh -k queue:"
    expect: pass
    timeout: 1800
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
`services/run-workers.ts` in Blood: the pool of `ari run --all` with more than one worker. The queue, the leases, the adoption of a live ari and the process of a worker are there already; until now `run_queue` refused more than one worker.

The pool belongs to `run_queue` alone, because a child process has one owner who has to wait for its end. The queue notes only which tasks are taken and which lease waits for a worker.

`run.notify` and `--watch` stay refused; they are parts of their own.

The comparison tells whole stories with `scripts/queue-story.sh`: both versions run the same script in a home of their own, with a stand-in for the agent. Agents wait for files and never for a time, so that the order of what a story prints does not depend on the machine.

Never start a real agent, and never signal a process that the story did not start. A story keeps its worktrees below its home.

Verify with `sh ariadne/scripts/test.sh -k worker:`, and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout> -k worker:`.
