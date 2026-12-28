---
title: "Every ready task of ari run in Blood"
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
depends: ["one-task-of-ari-run-in-blood", "shorter-tests-of-ari-run-and-a-refresh"]
criteria:
  - id: "AC-1"
    text: "ari run --all takes the ready tasks in the order of TypeScript, each in its own worktree and branch, and integrates each as one commit on the branch of the run; what it prints, exits with and leaves in git and below .git/ari/run is the same"
    checks: [queue]
  - id: "AC-2"
    text: "A run goes on after a crash of ari, of an agent or of git where TypeScript goes on: it stops or adopts what still runs, never signals a process that it cannot prove to be its own, and keeps the worktrees that hold work"
    checks: [queue]
  - id: "AC-3"
    text: "A task that cannot be integrated stays on its branch with the reason: a conflict, a check that fails on the combined tree, a branch that moved, a hook of the project that refuses. What only this version cannot judge stops the task as well, and is never a pass"
    checks: [queue]
  - id: "AC-4"
    text: "A signal ends the agent and the run, whose report says so, and the next run goes on with the task; nothing that the signal caused counts against it"
    checks: [queue]
  - id: "AC-5"
    text: "The run goes on past a task that waits for a person or has no agent, and the report names what the person does; ari run --report prints the newest report, live too"
    checks: [queue]
  - id: "AC-6"
    text: "ari run for one task holds the checkout: a second one is refused while the first lives, and the agent of a dead one is stopped first"
    checks: [queue]
  - id: "AC-7"
    text: "--watch and more than one worker, which this part leaves out, are refused with a message and run nothing"
    checks: [queue]
  - id: "AC-8"
    text: "The Blood code passes the type check and lint with no finding"
    checks: [blood]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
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
`ari run --all`, `ari run --report` and the command around `ari run`: the queue of `services/run-queue/`, the owner of a checkout, the handshake with an agent, the overlap of scopes and `commands/run*`.

The queue works with one worker and without notifications. Workers, `run.notify` and `--watch` follow in the next part, which adds its calls here; until then ari refuses `--watch` and more than one worker instead of doing something else than TypeScript.

The comparison tells whole stories: a script starts real runs of ari in a home of its own, with a stand-in for the agent, lets processes die at chosen moments and prints everything that the runs leave behind. Both versions run the same script, and only times, hashes, numbers of processes and paths are masked.

Never start a real agent, and never signal a process that the story did not start. A story keeps its worktrees below its home.

Verify with `sh ariadne/scripts/test.sh -k queue:`, and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout> -k queue:`.
