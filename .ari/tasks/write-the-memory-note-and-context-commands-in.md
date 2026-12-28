---
title: "Write the memory, note and context commands in Blood"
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
depends: ["keep-snapshots-and-take-over-the-memory-of"]
criteria:
  - id: "AC-1"
    text: "Every combination of options and operands of ari memory leads to the same request, or to the same refusal with the same hint and exit code, as in TypeScript"
    checks: [commands, recordings]
  - id: "AC-2"
    text: "ari memory, ari note and ari context write the same documents and the same texts to standard output, and the same warnings to standard error, as in TypeScript"
    checks: [commands, recordings]
  - id: "AC-3"
    text: "The browser asks the same questions in the same order with the same choices, goes back one level on Escape, archives a constraint or decision only after a yes, and never offers a restore"
    checks: [commands, recordings]
  - id: "AC-4"
    text: "What waits for the task notes fails with a clear message, and ariadne/AGENTS.md lists it as unfinished"
    checks: [commands, guides]
  - id: "AC-5"
    text: "No test reads or writes below the real home directory, and a restore runs only inside a fixture with a home of its own"
    checks: [commands]
  - id: "AC-6"
    text: "The Blood code passes the type check and lint with no finding, every wait goes through the platform, and ariadne/AGENTS.md lists the functions for the command line"
    checks: [blood, waits, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  commands:
    run: "sh ariadne/scripts/test.sh -k command:"
    expect: pass
    timeout: 900
  recordings:
    run: "test -s ariadne/fixtures/typescript/memory-requests.txt && test -s ariadne/fixtures/typescript/memory-commands.txt && test -s ariadne/fixtures/typescript/memory-browser.txt"
    expect: pass
    timeout: 30
  waits:
    run: "bun test ariadne/scripts/waits.test.ts --timeout 30000"
    expect: pass
    timeout: 120
  guides:
    run: "grep -q 'memory_request' ariadne/AGENTS.md && grep -q 'browse_memory' ariadne/AGENTS.md && grep -q 'memory_command' ariadne/AGENTS.md && grep -q 'Unfinished' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
A person and an agent read the memory of a project through these commands, so an option that Blood reads in another way changes what they see or what is archived, and nobody notices.

This task ports `packages/ariadne/src/commands/memory/` without `verify`, and `commands/snapshot-render.ts`. The commands are functions with their documents, texts, options and help; the command line that starts them belongs to another task, and so does `ari verify`.

`services/task-notes.ts` is not ported yet. Everything that reads it waits for it: `ari memory --notes`, and in the browser the tasks, the filter by task and the way from an entry to its task. These paths fail with a message that says so.

Only people run `ari memory --restore`. The tests carry it out inside their own temporary repositories with a home of their own, never through the installed `ari`.

Verify with `sh ariadne/scripts/test.sh -k command:`, and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout> -k command:`.
