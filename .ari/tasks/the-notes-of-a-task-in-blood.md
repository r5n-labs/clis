---
title: "The notes of a task in Blood"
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
depends: ["the-gates-and-the-life-of-a-task"]
criteria:
  - id: "AC-1"
    text: "The list of the tasks with their notes has the same rows, counts, order and unreadable tasks as in TypeScript"
    checks: [notes, recordings]
  - id: "AC-2"
    text: "The notes of one task name the same notes, questions with their answers, entries, used entries and snapshots as in TypeScript, whatever its status, and an unknown task is refused the same way"
    checks: [notes, recordings]
  - id: "AC-3"
    text: "Reading the notes changes no file"
    checks: [notes]
  - id: "AC-4"
    text: "The Blood code passes the type check and lint with no finding, and the guide names the functions for the callers"
    checks: [blood, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  notes:
    run: "sh ariadne/scripts/test.sh -k task-notes:"
    expect: pass
    timeout: 900
  recordings:
    run: "test -s ariadne/fixtures/typescript/task-notes.txt"
    expect: pass
    timeout: 30
  guides:
    run: "grep -q 'task_notes_listing' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---

`services/task-notes` of `packages/ariadne` and the documents that `ari memory --notes` prints. The memory lane needs both for that command and for parts of `ari memory --browse`; the text for people belongs to its commands.

Verify with `sh ariadne/scripts/test.sh -k task-notes:`, and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout> -k task-notes:`.
