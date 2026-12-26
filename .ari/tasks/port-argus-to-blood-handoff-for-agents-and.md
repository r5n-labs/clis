---
title: "Port argus to Blood: handoff for agents and report texts"
pack: "basic"
priority: "high"
labels: ["blood-port", "argus"]
scope:
  - argus/**
lock:
  - packages/**
  - clikit/**
  - atlas/**
  - sisyphus/**
  - argus/native/**
  - argus/src/domain/syntax/**
depends: [port-argus-to-blood-report-data-review-snapshots]
criteria:
  - id: "AC-1"
    text: "Every part of a handoff is byte for byte what TypeScript renders, for all candidates and for each queue, with and without a saved verdict file, with settled candidates left out or included, and for text that holds Markdown fences"
    checks: [handoff, recordings]
  - id: "AC-2"
    text: "Parts end at the same check as in TypeScript, also when a bundle is exactly as long as the limit, one byte longer, or one check alone is longer than a part"
    checks: [handoff, recordings]
  - id: "AC-3"
    text: "Splitting a handoff measures each check, question, context and piece of evidence once however many parts there are, and builds no document to learn that a part is full"
    checks: [handoff]
  - id: "AC-4"
    text: "Looking up a review id or an evidence id gives TypeScript's document, and an unknown id, a part that does not exist and a report without a snapshot give its message and hint"
    checks: [handoff, recordings]
  - id: "AC-5"
    text: "The texts of a dry run, of a run and of a created snapshot are those of TypeScript, and the commands in them reach a shell as the same words for paths and Git bases with spaces, quotes and dollar signs"
    checks: [report, recordings]
  - id: "AC-6"
    text: "Everything ported before still passes, and the Blood code passes the type check and lint with no finding"
    checks: [all, blood]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  handoff:
    run: "sh argus/scripts/test.sh -k handoff:"
    expect: pass
    timeout: 900
  report:
    run: "sh argus/scripts/test.sh -k report:"
    expect: pass
    timeout: 900
  recordings:
    run: "for name in report-handoff report-batches report-texts; do test -s argus/fixtures/typescript/$name.txt || exit 1; done; ! grep -rn 'packages/argus' argus/src --include=*_tests.blood"
    expect: pass
    timeout: 30
  all:
    run: sh argus/scripts/test.sh
    expect: pass
    timeout: 1800
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
A reviewer, usually a coding agent, gets the open checks of a snapshot as numbered parts of at most 120000 bytes, each with the questions, contexts and sources that its checks name. This task ports `reports/ReviewCatalogue.ts`, `renderBundle` of `reports/llm.ts`, `reports/snapshot-summary.ts`, `reports/terminal.ts` and `reports/shell.ts`.

Part numbers are printed by one command and used by another, so both versions have to split a snapshot at the same checks. TypeScript writes the whole growing bundle again for every candidate to see whether it still fits. Here the length of a bundle is the sum of the lengths of its members, each measured once.

`llmParts` and `evidenceBundle` in `reports/llm.ts` serve only the HTML viewer, which stays TypeScript, so they are not ported.

Out of scope: the HTML viewer (a task of its own), and the command line, which reads options and prints what these functions give.

Verify with `sh argus/scripts/test.sh -k handoff:` and `-k report:`; `sh argus/scripts/record.sh <checkout> -k handoff:` compares with TypeScript again.
