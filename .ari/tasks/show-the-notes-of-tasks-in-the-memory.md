---
title: "Show the notes of tasks in the memory commands in Blood"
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
depends: ["write-the-memory-note-and-context-commands-in", "the-notes-of-a-task-in-blood"]
criteria:
  - id: "AC-1"
    text: "ari memory --notes and ari memory --notes <task> write the same documents and the same texts, and refuse the same way, as in TypeScript"
    checks: [commands, recordings]
  - id: "AC-2"
    text: "The browser lists the tasks, shows what a task left behind with its entries and snapshots, filters entries by task and opens a task from an entry, with the same questions, choices and git commands as in TypeScript"
    checks: [commands, recordings]
  - id: "AC-3"
    text: "No path of these commands is refused because the port is unfinished, and the steps of the tests leave no choice of the browser out"
    checks: [commands, gaps]
  - id: "AC-4"
    text: "A changed text of the lists, passes, proposals, imports and snapshots fails a test that needs no live run"
    checks: [commands, recordings]
  - id: "AC-5"
    text: "The Blood code passes the type check and lint with no finding, every wait goes through the platform, and ariadne/AGENTS.md describes the functions"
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
    run: "test -s ariadne/fixtures/typescript/memory-commands-tasks.txt && test -s ariadne/fixtures/typescript/memory-commands-plans.txt && test -s ariadne/fixtures/typescript/memory-browser.txt"
    expect: pass
    timeout: 30
  gaps:
    run: "! grep -rqE 'task_notes_missing|leads_to_gap|UNFINISHED_HINT|UNFINISHED[.]test|notes of tasks yet' ariadne/src ariadne/scripts ariadne/AGENTS.md"
    expect: pass
    timeout: 30
  waits:
    run: "bun test ariadne/scripts/waits.test.ts --timeout 30000"
    expect: pass
    timeout: 120
  guides:
    run: "grep -q 'render_task_notes' ariadne/AGENTS.md && grep -q 'render_notes_listing' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
The commands of the memory were ported before the notes of a task could be read, so `ari memory --notes`, the tasks of the browser, its filter by task and the way from an entry to its task fail with a message. `services/workflow/task_notes.blood` reads the notes now. This task fills the gaps and takes the message, the marks in the tests and the section of the guide away.

It also adds the tests that the mutation checks of the commands ask for: several texts were compared only in a live run, which CI does not have.

Only people run `ari memory --restore`. The tests carry it out inside their own temporary repositories with a home of their own, never through the installed `ari`.

Verify with `sh ariadne/scripts/test.sh -k command:`, and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout> -k command:`.
