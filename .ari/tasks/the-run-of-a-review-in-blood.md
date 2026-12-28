---
title: "The run of a review in Blood"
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
depends: ["the-gates-and-the-life-of-a-task"]
criteria:
  - id: "AC-1"
    text: "A review by an agent, as a gate and by itself, gives the same outcome, problems, findings, evidence and lines of the ledger as in TypeScript, and a failed verdict stands under the same conditions"
    checks: [review, recordings]
  - id: "AC-2"
    text: "A reviewer or an argus that did not start, was interrupted, ran out of time, failed or changed the tree never leads to a review that passed"
    checks: [review]
  - id: "AC-3"
    text: "argus and the reviewer start only once a person trusts the configuration; argus gets the same arguments, variables and answers as in TypeScript, and the file with the answers is private and gone after every end"
    checks: [review, recordings]
  - id: "AC-4"
    text: "A signal at any git command of a review leaves no copy, no answers and no verdict"
    checks: [review]
  - id: "AC-5"
    text: "The document and the text of the command are the same as in TypeScript"
    checks: [review]
  - id: "AC-6"
    text: "The Blood code passes the type check and lint with no finding, and the guide describes how a review runs"
    checks: [blood, guides, waits]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  review:
    run: "sh ariadne/scripts/test.sh -k review:"
    expect: pass
    timeout: 900
  recordings:
    run: "test -s ariadne/fixtures/typescript/review-runs.txt && test -s ariadne/fixtures/typescript/review-argus-evidence.txt"
    expect: pass
    timeout: 30
  guides:
    run: "grep -q 'run_review' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
  waits:
    run: bun test ariadne/scripts
    expect: pass
    timeout: 300
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---

The rest of slice B2 of the port of ari to Blood: `services/review/{run,argus-evidence,argus-process,argus-verdicts,stored,command}` and what `commands/review` prints, of `packages/ariadne`.

A reviewer judges a change that it must not trust, and its answer decides whether a stage ends. So every doubt has to fail the review: a changed tree, an answer that cannot be read, a run that did not end by itself.

The command itself comes with the entry point of ari. Verify with `sh ariadne/scripts/test.sh -k review:`, and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout> -k review:`.
