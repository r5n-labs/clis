---
title: "Journal, history and settings files of ari in Blood"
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
depends: ["waits-processes-git-and-the-store-of-ari"]
criteria:
  - id: "AC-1"
    text: "The journal is read from its end and in batches, lines that are no event of the task are passed over, and the names of ledger files are given and ordered as in TypeScript"
    checks: [journal, recordings]
  - id: "AC-2"
    text: "The state of a task and the kinship of commits are read from the history of git as in TypeScript"
    checks: [history, recordings]
  - id: "AC-3"
    text: "A settings file of an agent is read and changed as in TypeScript: comments, layout, order and line breaks stay, for every case of its tests and for generated files"
    checks: [settings, recordings]
  - id: "AC-4"
    text: "What the commands share refuses and prints the same as in TypeScript"
    checks: [shared, recordings]
  - id: "AC-5"
    text: "The Blood code passes the type check and lint with no finding, and ariadne/AGENTS.md lists the functions for the slices that follow"
    checks: [blood, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  journal:
    run: "sh ariadne/scripts/test.sh -k journal:"
    expect: pass
    timeout: 900
  history:
    run: "sh ariadne/scripts/test.sh -k history:"
    expect: pass
    timeout: 900
  settings:
    run: "sh ariadne/scripts/test.sh -k settings:"
    expect: pass
    timeout: 900
  shared:
    run: "sh ariadne/scripts/test.sh -k shared:"
    expect: pass
    timeout: 900
  recordings:
    run: "test -s ariadne/fixtures/typescript/journal-lines.txt && test -s ariadne/fixtures/typescript/json-edits.txt"
    expect: pass
    timeout: 30
  guides:
    run: "grep -q 'edit_json' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
The hooks, the set-up, the run and the memory of ari read the journal, the history of a task and the settings files of agents. A settings file belongs to the user, so an edit must leave everything else in it as it was.

This task adds `journal`, `ledger-files`, `task-history`, `hooks/settings-file`, `hooks/json-edit`, `canonicalPath`, the result type of `doctor` and `commands/shared` of `packages/ariadne/src`.

Verify with `sh ariadne/scripts/test.sh -k journal:` and the other prefixes, and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout>`.
