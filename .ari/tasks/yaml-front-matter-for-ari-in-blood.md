---
title: "YAML front matter for ari in Blood"
pack: "basic"
priority: "high"
labels: ["blood-port", "ariadne"]
scope:
  - ariadne/**
  - package.lock
lock:
  - packages/**
  - clikit/**
  - atlas/**
  - sisyphus/**
  - hydra/**
  - argus/**
depends: ["json-checked-values-globs-and-markdown-for-ari"]
criteria:
  - id: "AC-1"
    text: "Front matter that TypeScript reads gives the same values in Blood or is refused with a message, never another value: hand-written forms, a closing bracket in column 0, merge keys, unknown aliases, repeated keys, several documents, and generated texts"
    checks: [yaml, recordings]
  - id: "AC-2"
    text: "Text that TypeScript refuses is refused, and what ari itself says about it has the same words; only the words of the YAML parser may differ, and docs/changes-from-ts.md says so"
    checks: [yaml, changes]
  - id: "AC-3"
    text: "Front matter that ari writes reads back as the same values, for strings of every kind"
    checks: [yaml]
  - id: "AC-4"
    text: "The Blood code passes the type check and lint with no finding, and ariadne/AGENTS.md says how to read and write front matter"
    checks: [blood, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  yaml:
    run: "sh ariadne/scripts/test.sh -k yaml:"
    expect: pass
    timeout: 900
  recordings:
    run: "test -s ariadne/fixtures/typescript/yaml-documents.txt"
    expect: pass
    timeout: 30
  changes:
    run: "grep -q '## Front matter' ariadne/docs/changes-from-ts.md"
    expect: pass
    timeout: 30
  guides:
    run: "grep -q '## Front matter' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
Contracts, knowledge entries and packs are YAML that people write by hand. TypeScript reads them with `Bun.YAML`; Blood has the package `yaml`, which reads some texts in another way.

This task adds `ariadne/src/domain/yaml/`: an adapter that gives the values `Bun.YAML` gives, the search for repeated and unreadable keys, and front matter. A text whose values could differ is refused.

Verify with `sh ariadne/scripts/test.sh -k yaml:` and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout> -k yaml:`.
