---
title: "One task of ari run in Blood"
pack: "basic"
priority: "high"
labels: ["blood-port", "ariadne"]
scope:
  - ariadne/**
lock:
  - packages/**
  - clikit/**
  - atlas/**
  - sisyphus/**
  - hydra/**
  - argus/**
depends: ["agent-processes-and-the-ledger-of-ari-run", "leases-locks-and-branches-of-ari-run-in", "the-gates-and-the-life-of-a-task", "keep-snapshots-and-take-over-the-memory-of"]
criteria:
  - id: "AC-1"
    text: "The prompt of a turn has the bytes of TypeScript for every reason that a turn can start with, and what a gate, a check or a note says stays quoted in it"
    checks: [run]
  - id: "AC-2"
    text: "A run chooses its task and its agents, refuses, takes turns, settles, waits, retries and ends as in TypeScript, and both versions leave the same record, journal and lines of the turns file"
    checks: [run]
  - id: "AC-3"
    text: "No agent starts before the routes of all stages are checked and a person trusts the repository, and a refusal leaves the task as it was"
    checks: [run]
  - id: "AC-4"
    text: "A signal ends a run at once, also between two turns, and is never recorded as a result of the task"
    checks: [run]
  - id: "AC-5"
    text: "A finished stage keeps a snapshot as in TypeScript, and a snapshot that fails stops nothing"
    checks: [run]
  - id: "AC-6"
    text: "The Blood code passes the type check and lint with no finding, and ariadne/AGENTS.md lists the functions for the queue"
    checks: [blood, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  run:
    run: "sh ariadne/scripts/test.sh -k run:"
    expect: pass
    timeout: 900
  guides:
    run: "grep -q '^## The run of one task' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
This task adds `services/run-loop.ts`, `run-turn.ts` and `run-prompt.ts` of `packages/ariadne` to the Blood Ariadne: the prompt of a turn, one turn of an agent, and the loop that takes a task from turn to turn until it is done, blocked, waiting or without an agent. `finishStage` and `doneDocument`, which waited for the snapshots, come with it.

The queue of `ari run --all`, the hold on a checkout and the commands are not part of it. They call `run_agent`, whose signature is in `ariadne/AGENTS.md`.

Agents in the tests are shell scripts in the directory of the test, each with a home of its own. No test starts a real agent, and none asks a person for their trust through a variable.

Verify with `sh ariadne/scripts/test.sh -k run:`, and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout> -k run:`.
