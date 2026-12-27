---
title: "Add the cases that mutations of the memory commands ask for"
pack: "basic"
labels: ["blood-port", "ariadne"]
scope:
  - ariadne/**
lock:
  - packages/**
  - clikit/**
depends: ["show-the-notes-of-tasks-in-the-memory"]
criteria:
  - id: "AC-1"
    text: "The recordings hold a forced preview of a proposal, the warnings of an applied one, an import from a named directory and from a subdirectory, and hidden characters in what the browser says and asks"
    checks: [commands, cases]
  - id: "AC-2"
    text: "Every new case gives the same in Blood and in TypeScript, and the Blood code passes the type check and lint with no finding"
    checks: [commands, blood]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  commands:
    run: "sh ariadne/scripts/test.sh -k command:"
    expect: pass
    timeout: 1200
  cases:
    run: "grep -q '\"q.json\",\"--dry-run\",\"--force\"' ariadne/fixtures/typescript/memory-commands-passes.txt && grep -q '\"--from\",\"../../exported\"' ariadne/fixtures/typescript/memory-commands-imports.txt"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
Each rule of the memory commands was changed once in a copy of the code. Where no test failed, either a case was missing or the changed rule could not make a difference. This task adds the missing cases and changes no behaviour.

A rule that stays without a test is named in the report of the port, with the reason.

Verify with `sh ariadne/scripts/test.sh -k command:`, and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout> -k command:`.
