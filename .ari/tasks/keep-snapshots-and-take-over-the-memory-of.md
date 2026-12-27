---
title: "Keep snapshots and take over the memory of Claude Code in Blood"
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
depends: ["run-the-sleep-pass-proposals-and-undo-of"]
criteria:
  - id: "AC-1"
    text: "A snapshot holds the plan that it holds in TypeScript, equal plans are saved once, old snapshots are pruned by the same rule, and a restore changes only the designs and refuses for the same reasons"
    checks: [snapshot, recordings]
  - id: "AC-2"
    text: "The memory of Claude Code is found in the same place, its files are read and judged as in TypeScript, and a memory that may not be read is a refusal and never an empty list"
    checks: [import, recordings]
  - id: "AC-3"
    text: "A proposal is refused with the same problems, the privacy guard stands in front of every write, and an undo takes back what an import created, also when the import stopped half way"
    checks: [import, recordings]
  - id: "AC-4"
    text: "No test reads or writes below the real home directory: a home outside the fixture is refused on the Blood and on the TypeScript side before a step does anything"
    checks: [import]
  - id: "AC-5"
    text: "The Blood code passes the type check and lint with no finding, every wait goes through the platform, and ariadne/AGENTS.md lists the functions for the slices that follow"
    checks: [blood, waits, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  snapshot:
    run: "sh ariadne/scripts/test.sh -k snapshot:"
    expect: pass
    timeout: 900
  import:
    run: "sh ariadne/scripts/test.sh -k import:"
    expect: pass
    timeout: 900
  memory:
    run: "sh ariadne/scripts/test.sh -k memory: && sh ariadne/scripts/test.sh -k sleep:"
    expect: pass
    timeout: 900
  recordings:
    run: "test -s ariadne/fixtures/typescript/snapshots.txt && test -s ariadne/fixtures/typescript/imported.txt"
    expect: pass
    timeout: 30
  waits:
    run: "bun test ariadne/scripts/waits.test.ts --timeout 30000"
    expect: pass
    timeout: 120
  guides:
    run: "grep -q 'snapshot_automatically' ariadne/AGENTS.md && grep -q 'restore_snapshot' ariadne/AGENTS.md && grep -q 'pending_import' ariadne/AGENTS.md && grep -q 'apply_import' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
A snapshot is what is left of a plan when a context is thrown away, and an import turns private files of a user into entries of a repository that may be public. So the Blood version has to keep and give back the same bytes, and it must refuse wherever it cannot tell what may be committed.

This task ports `packages/ariadne/src/services/{snapshots,memory-import,claude-memory}/` and `services/doctor/auto-memory.ts`. The commands `ari memory --snapshot`, `--restore` and `--import`, the hooks that save a snapshot or hint at an import, and the other checks of `ari doctor` belong to other tasks.

Claude Code keeps its memory in the home directory of the user. Every test here runs with a home inside its own temporary directory, checks that before each step, and never looks at the real one, not even to compare.

Tests that the mutations of the sleep pass ask for are part of this task as well.

Verify with `sh ariadne/scripts/test.sh -k snapshot:` and `-k import:`, and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout>`.
