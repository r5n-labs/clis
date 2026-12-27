---
title: "Argus settles the stars of a glob as Bun.Glob does"
pack: "basic"
priority: "normal"
labels: ["argus"]
scope:
  - argus/**
lock:
  - packages/**
  - clikit/**
  - atlas/**
  - hydra/**
  - sisyphus/**
criteria:
  - id: "AC-1"
    text: "A pattern with several stars, before a group or before a /, decides a path as Bun.Glob does, over recorded samples and random pairs"
    checks: [patterns]
  - id: "AC-2"
    text: "docs/changes-from-ts.md names the patterns that still differ and how many random pairs did, and everything else still passes"
    checks: [docs, blood, all]
checks:
  patterns:
    run: "sh argus/scripts/test.sh -k project: && grep -q '=== stars' argus/fixtures/typescript/project-glob-groups.txt"
    expect: pass
    timeout: 900
  docs:
    run: "grep -q 'takes a `/` itself' argus/docs/changes-from-ts.md"
    expect: pass
    timeout: 30
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  all:
    run: sh argus/scripts/test.sh
    expect: pass
    timeout: 3600
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 3
---
The matcher tried every length of every star as soon as a pattern had a group anywhere, and after a literal
`/` in a pattern without one. `Bun.Glob` does so only once the start of a branch goes with the path; up to
there a star is settled when a later star or a `/` was reached. So `*[!a]/{a,b}` matched `b//a`, which
`Bun.Glob` rejects. The rule was found by comparing, first for ariadne, and sisyphus has it already.
