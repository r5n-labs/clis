---
title: "JavaScript regular expressions for ari in Blood"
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
depends: ["javascript-text-and-unicode-normalisation-for-ari-in"]
criteria:
  - id: "AC-1"
    text: "Every regular expression of packages/ariadne/src, the ones built while the program runs included, finds in Blood what it finds in JavaScript: whether it matches, where, every group, and the results of replace and split, over shared texts and texts made for that pattern"
    checks: [patterns, recordings]
  - id: "AC-2"
    text: "A pattern whose meaning could change is refused when it is built, with the reason, and a pattern that JavaScript refuses is told apart from one that only the translation cannot take"
    checks: [patterns]
  - id: "AC-3"
    text: "A search that spends the engine's budget, and a match that ends inside a character above U+FFFF, are failures that the caller has to handle, never an answer"
    checks: [patterns]
  - id: "AC-4"
    text: "The Blood code passes the type check and lint with no finding, and ariadne/AGENTS.md says how to write a pattern, what is refused and how the comparison runs"
    checks: [blood, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  patterns:
    run: "sh ariadne/scripts/test.sh -k pattern:"
    expect: pass
    timeout: 900
  recordings:
    run: "test -s ariadne/fixtures/typescript/pattern-ari.txt"
    expect: pass
    timeout: 30
  guides:
    run: "grep -q '## Patterns' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
ari decides with regular expressions what a secret is, what a shell command may do and how a word is quoted. Blood's engine follows PCRE, which reads `\w`, `\d`, `\b`, `\s`, `.`, `$`, the flag `i`, characters above U+FFFF and the groups of a loop in another way, and gives up after a budget of steps.

This task adds `ariadne/src/domain/patterns/`: a reader of JavaScript's syntax, a writer that uses only the part of the engine's syntax whose meaning is the same, and the functions that match, replace and split. A pattern that cannot be translated exactly is refused instead of being given a near meaning.

Verify with `sh ariadne/scripts/test.sh -k pattern:` and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout> -k pattern:`; a recording also compares many more texts than it keeps.
