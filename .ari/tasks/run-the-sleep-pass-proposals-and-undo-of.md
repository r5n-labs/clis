---
title: "Run the sleep pass, proposals and undo of ari in Blood"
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
depends: ["rank-and-change-knowledge-and-build-the-context"]
criteria:
  - id: "AC-1"
    text: "A pass prunes, archives, reports candidates and writes its ledger entry as in TypeScript, a preview and the facts of a pass change no file, and a pass is due for the same reasons"
    checks: [sleep, recordings]
  - id: "AC-2"
    text: "A proposal is refused with the same problems, the guard and the rehearsal stand in front of every write, and what it creates, archives and marks is what TypeScript leaves"
    checks: [sleep, recordings]
  - id: "AC-3"
    text: "An undo and an unarchive give back the exact bytes, refuse when a file is no longer as the ledger left it, and change nothing when they refuse"
    checks: [sleep, recordings]
  - id: "AC-4"
    text: "The Blood code passes the type check and lint with no finding, every wait goes through the platform, and ariadne/AGENTS.md lists the functions for the slices that follow"
    checks: [blood, waits, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  sleep:
    run: "sh ariadne/scripts/test.sh -k sleep:"
    expect: pass
    timeout: 900
  memory:
    run: "sh ariadne/scripts/test.sh -k memory:"
    expect: pass
    timeout: 900
  recordings:
    run: "test -s ariadne/fixtures/typescript/sleep.txt"
    expect: pass
    timeout: 30
  waits:
    run: "bun test ariadne/scripts/waits.test.ts --timeout 30000"
    expect: pass
    timeout: 120
  guides:
    run: "grep -q 'sleep_when_pending' ariadne/AGENTS.md && grep -q 'apply_proposal' ariadne/AGENTS.md && grep -q 'undo_sleep' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
The sleep pass rewrites the committed knowledge of a repository, so a pass of the Blood version has to archive the same entries for the same reasons, and an undo has to give back every byte.

This task ports `packages/ariadne/src/services/{sleep,sleep-due,sleep-candidates,sleep-usage,sleep-rehearsal,sleep-proposal,sleep-apply,sleep-undo}.ts`, and what is left of `sleep-changes.ts`, `sleep-ledger.ts` and `sleep-ledger-schema.ts`. The commands `ari memory` and `ari note`, the hooks that start a pass and what `ari doctor` says about it belong to other tasks.

Everything is written down in the ledger before it is done, and in the order of TypeScript, so that a pass or a proposal that stops half way can be undone.

Tests that the mutations of the earlier slices ask for are part of this task as well.

Verify with `sh ariadne/scripts/test.sh -k sleep:` and `-k memory:`, and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout>`.
