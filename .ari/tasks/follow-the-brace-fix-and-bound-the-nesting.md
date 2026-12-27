---
title: "Follow the brace fix and bound the nesting of shell commands in Blood"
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
depends: ["split-shell-commands-into-words-for-ari-in"]
criteria:
  - id: "AC-1"
    text: "A sequence whose first or last number a double cannot count stays as it is written, and the other braces of the word are read, as in the corrected TypeScript"
    checks: [shell]
  - id: "AC-2"
    text: "A command line with more than 1,000 commands inside each other is refused with a failure, never read in part, and docs/changes-from-ts.md says so"
    checks: [shell, changes]
  - id: "AC-3"
    text: "A file that a command names is found by the path functions that the rest of ari uses"
    checks: [shell, blood]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  shell:
    run: "sh ariadne/scripts/test.sh -k shell:"
    expect: pass
    timeout: 900
  changes:
    run: "grep -q '1,000 commands inside each other' ariadne/docs/changes-from-ts.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
The hook of the TypeScript ari read a sequence of numbers above 2^53 for ever. It is corrected now: such a sequence is no sequence, and how many words a sequence gives is known before the first is made. The Blood code left the whole word alone instead, so the other braces of the word were not read. It follows the correction.

Commands inside commands take a level each, and every level keeps its own text. An agent can write thousands of levels, so there is a bound now. Above it the hook cannot check the command and stops it.

Verify with `sh ariadne/scripts/test.sh -k shell:` and compare with the corrected TypeScript with `sh ariadne/scripts/record.sh <checkout> -k shell:`.
