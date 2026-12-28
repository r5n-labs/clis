---
title: "The watch of ari run in Blood"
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
    text: "ari run --all --watch starts a pass at the times of TypeScript: first at once, then when something changed that a pass may have to do with, when a failed pass is due again and when a task without an agent is, and it tells the same lines meanwhile"
    checks: [watch]
  - id: "AC-2"
    text: "The watch ends by itself only when a person is needed, with the exit code and the document or the text of TypeScript, and goes on after every refusal that a person can lift meanwhile"
    checks: [watch]
  - id: "AC-3"
    text: "A signal ends the pass and its agents before the watch, leaves no lock, and gives the exit code of the signal without a document"
    checks: [watch]
  - id: "AC-4"
    text: "Between two passes the watch delivers what waits, under the lock of the runs and only while no run has it, and what was heard but could not be written down is sent again"
    checks: [watch]
  - id: "AC-5"
    text: "A run over all tasks and its notifications do what they did before"
    checks: [queue]
  - id: "AC-6"
    text: "The Blood code passes the type check and lint with no finding"
    checks: [blood]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  watch:
    run: "sh ariadne/scripts/test.sh -k watch:"
    expect: pass
    timeout: 1800
  queue:
    run: "sh ariadne/scripts/test.sh -k queue: -k notify:"
    expect: pass
    timeout: 1800
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
`services/run-watch/` in Blood, and the options `--watch` and `--interval` of `ari run`, which were refused until now.

A pass is an `ari run --all --json` in a process of its own, so a watch that dies leaves nothing behind but what a run leaves.

The loop takes the clock and everything it does from a service. The comparison plays the loops of both versions with the same script on a simulated clock, and tells whole stories with `scripts/queue-story.sh` for what a simulated clock cannot show.

Verify with `sh ariadne/scripts/test.sh -k watch:`, and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout> -k watch:`.
