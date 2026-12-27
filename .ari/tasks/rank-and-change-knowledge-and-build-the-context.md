---
title: "Rank and change knowledge and build the context of a task in Blood"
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
depends: ["guard-what-ari-commits-and-read-local-notes"]
criteria:
  - id: "AC-1"
    text: "Words, scores and the order of a search, the similarity and the differences of two entries, and whether two scopes may hold the same file are those of TypeScript; a score differs at most in its last bit, where the C library rounds the logarithm wrongly"
    checks: [search, recordings]
  - id: "AC-2"
    text: "Entries are added, listed, searched, shown, archived and superseded as in TypeScript, with the same files, ids, ledger entries and refusals, and the guard stands in front of every text that would be committed"
    checks: [memory, recordings]
  - id: "AC-3"
    text: "The context pack of a task is that of TypeScript, byte for byte, for every budget: sections, order, omissions, quoting, hash and the journal event"
    checks: [context, recordings]
  - id: "AC-4"
    text: "The Blood code passes the type check and lint with no finding, every wait goes through the platform, and ariadne/AGENTS.md lists the functions for the slices that follow"
    checks: [blood, waits, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  search:
    run: "sh ariadne/scripts/test.sh -k search:"
    expect: pass
    timeout: 900
  memory:
    run: "sh ariadne/scripts/test.sh -k memory:"
    expect: pass
    timeout: 900
  context:
    run: "sh ariadne/scripts/test.sh -k context:"
    expect: pass
    timeout: 900
  guard:
    run: "sh ariadne/scripts/test.sh -k guard:"
    expect: pass
    timeout: 900
  recordings:
    run: "test -s ariadne/fixtures/typescript/search.txt && test -s ariadne/fixtures/typescript/memory.txt && test -s ariadne/fixtures/typescript/context.txt"
    expect: pass
    timeout: 30
  waits:
    run: "bun test ariadne/scripts/waits.test.ts --timeout 30000"
    expect: pass
    timeout: 120
  guides:
    run: "grep -q 'build_context' ariadne/AGENTS.md && grep -q 'supersede_entry' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
An agent reads the context pack of its task before it works, so the pack has to hold the same entries in the same order as today, and the entries that it leaves out have to be the same ones too.

This task ports `packages/ariadne/src/domain/{bm25,similarity,content-terms,entry-differences,entry-filter,scope-overlap}.ts` and `packages/ariadne/src/services/{knowledge,knowledge-supersede,context,context-failure}.ts`, and from `sleep-ledger.ts` and `sleep-changes.ts` what `supersedeEntry` writes. Reading the ledger and `instruction-imports.ts` belong to other tasks.

A score adds up logarithms. The `Math.log` of JavaScript is that of the C library, which rounds the last bit wrongly for a few numbers and not for the same ones on macOS and Linux. Blood rounds correctly everywhere; `ariadne/docs/changes-from-ts.md` lists it.

Tests that the mutations of the guard ask for are part of this task as well.

Verify with `sh ariadne/scripts/test.sh -k search:`, `-k memory:` and `-k context:`, and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout>`.
