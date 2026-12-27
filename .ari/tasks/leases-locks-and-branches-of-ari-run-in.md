---
title: "Leases, locks and branches of ari run in Blood"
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
depends: ["agent-processes-and-the-ledger-of-ari-run"]
criteria:
  - id: "AC-1"
    text: "Leases are written, read, changed and removed as in TypeScript, byte for byte, both versions read each other's, and only one process at a time changes one"
    checks: [leases]
  - id: "AC-2"
    text: "The lock of a run is taken, refused, taken over and given back as in TypeScript, also between both versions"
    checks: [queue]
  - id: "AC-3"
    text: "The place of the worktrees, the branch of a run and the tasks on it are found, checked and moved as in TypeScript, with the same git commands and refusals"
    checks: [queue]
  - id: "AC-4"
    text: "The worktree that holds a task, the command and environment of a worker, and what a worker reported are the same as in TypeScript"
    checks: [claims, workers]
  - id: "AC-5"
    text: "An agent process starts only after require_trusted_config has allowed it, and each way to start one is tested with commands that nobody trusts"
    checks: [agents, trust]
  - id: "AC-6"
    text: "The Blood code passes the type check and lint with no finding, and ariadne/AGENTS.md lists the functions for the slices that follow"
    checks: [blood, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  leases:
    run: "sh ariadne/scripts/test.sh -k lease:"
    expect: pass
    timeout: 900
  queue:
    run: "sh ariadne/scripts/test.sh -k queue:"
    expect: pass
    timeout: 900
  claims:
    run: "sh ariadne/scripts/test.sh -k claim:"
    expect: pass
    timeout: 900
  workers:
    run: "sh ariadne/scripts/test.sh -k worker:"
    expect: pass
    timeout: 900
  agents:
    run: "sh ariadne/scripts/test.sh -k agent:"
    expect: pass
    timeout: 900
  trust:
    run: "grep -rq 'require_trusted_config(' ariadne/src/services/processes"
    expect: pass
    timeout: 30
  guides:
    run: "grep -q '## Leases, locks and branches' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
Several runs, workers and worktrees share one repository. This task adds the parts of `packages/ariadne/src/services` that keep them apart: `run-queue/{paths,git,lease,lease-schema,lock,location,branch,tip}`, `worktrees`, `run-worker-process` and the rest of `run-ledger/`. The queue itself follows later.

It also puts the check of trust in front of every agent process, once that check has been taken over.

Verify with `sh ariadne/scripts/test.sh -k lease:` and the other prefixes, and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout>`.
