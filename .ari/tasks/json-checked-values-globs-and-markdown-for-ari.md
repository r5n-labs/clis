---
title: "JSON, checked values, globs and Markdown for ari in Blood"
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
depends: ["javascript-regular-expressions-for-ari-in-blood"]
criteria:
  - id: "AC-1"
    text: "Any JSON value is written with the bytes of stableStringify and stableLine: numbers, escapes, keys in the order of UTF-16 units with the ones that look like integers first; its SHA-256 is the same"
    checks: [json, recordings]
  - id: "AC-2"
    text: "Every reader of validate.ts accepts the same values and refuses the others with the same text, for generated values of every kind, and slugify and uniqueId give the same ids"
    checks: [value, recordings]
  - id: "AC-3"
    text: "A glob matches the paths that Bun.Glob matches, extended groups included, and every problem of a glob has the same text"
    checks: [glob, recordings]
  - id: "AC-4"
    text: "Quoting, visible text, Markdown sections, line differences and token estimates give what TypeScript gives, over generated texts with fences, comments, line breaks, hidden characters and characters above U+FFFF"
    checks: [quote, markdown, recordings]
  - id: "AC-5"
    text: "The Blood code passes the type check and lint with no finding, and ariadne/AGENTS.md names the functions with their TypeScript counterparts and says which code came from argus"
    checks: [blood, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  json:
    run: "sh ariadne/scripts/test.sh -k json:"
    expect: pass
    timeout: 900
  value:
    run: "sh ariadne/scripts/test.sh -k value:"
    expect: pass
    timeout: 900
  glob:
    run: "sh ariadne/scripts/test.sh -k glob:"
    expect: pass
    timeout: 900
  quote:
    run: "sh ariadne/scripts/test.sh -k quote:"
    expect: pass
    timeout: 900
  markdown:
    run: "sh ariadne/scripts/test.sh -k markdown:"
    expect: pass
    timeout: 900
  recordings:
    run: "test -s ariadne/fixtures/typescript/json-texts.txt && test -s ariadne/fixtures/typescript/value-readers.txt && test -s ariadne/fixtures/typescript/glob-matches.txt && test -s ariadne/fixtures/typescript/quote-texts.txt && test -s ariadne/fixtures/typescript/markdown-sections.txt"
    expect: pass
    timeout: 30
  guides:
    run: "grep -q '## Values' ariadne/AGENTS.md && grep -q '0d2cc454' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
Records, contracts and trust in ari are covered by hashes over JSON that sorts its keys, and every file a person writes passes through one set of readers whose texts people and agents know. All later slices stand on both.

This task adds `ariadne/src/domain/json/` and `ariadne/src/domain/files/glob.blood`, taken over from argus, and the values of `packages/ariadne/src/domain/`: `json`, `hash`, `ids`, `validate`, `glob`, `quote`, `visible-text`, `markdown-sections`, `line-diff` and `tokens`. Patterns that only test the characters of a word are written as loops, so they cannot run out of the engine's budget.

Verify with `sh ariadne/scripts/test.sh -k json:` and the other prefixes, and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout>`.
