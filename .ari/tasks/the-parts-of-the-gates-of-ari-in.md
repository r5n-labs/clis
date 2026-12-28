---
title: "The parts of the gates of ari in Blood"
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
depends: []
criteria:
  - id: "AC-1"
    text: "A design gets the template of TypeScript, and the report on a design names the same problems and counts the same sections and criteria"
    checks: [designs]
  - id: "AC-2"
    text: "The next action and the order of the tasks that can start are those of TypeScript for generated sets of tasks, broken contracts, cycles, claimed tasks and unknown packs"
    checks: [next]
  - id: "AC-3"
    text: "The results of a stage are classified as in TypeScript, a gate that could not run never counts as passed, and the limit of a review and its explanation are the same"
    checks: [outcomes]
  - id: "AC-4"
    text: "The evidence of commands, the artifact gate and the design templates on disk give the results, words and files of TypeScript"
    checks: [gates]
  - id: "AC-5"
    text: "The regression gate runs the checks on the base commit with the present test files and on the working tree, with the results and git commands of TypeScript"
    checks: [regression, recordings]
  - id: "AC-6"
    text: "The worktree of the base is gone after success, failure and every signal, and no other worktree is touched"
    checks: [regression]
  - id: "AC-7"
    text: "The Blood code passes the type check and lint with no finding, and ariadne/AGENTS.md lists the functions for the slices that follow"
    checks: [blood, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  designs:
    run: "sh ariadne/scripts/test.sh -k design:"
    expect: pass
    timeout: 900
  next:
    run: "sh ariadne/scripts/test.sh -k next:"
    expect: pass
    timeout: 900
  outcomes:
    run: "sh ariadne/scripts/test.sh -k outcome:"
    expect: pass
    timeout: 900
  gates:
    run: "sh ariadne/scripts/test.sh -k gate:"
    expect: pass
    timeout: 900
  regression:
    run: "sh ariadne/scripts/test.sh -k regression:"
    expect: pass
    timeout: 900
  recordings:
    run: "test -s ariadne/fixtures/typescript/regressions.txt && test -s ariadne/fixtures/typescript/next-actions.txt"
    expect: pass
    timeout: 30
  guides:
    run: "grep -q '^## Gates' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
Five other parts of the port wait for the gates. This task ports what the gates are built from: `domain/{design,next,outcomes,review-limit}` and `services/{evidence,regression,base-worktree,artifact-gate,design-scaffold}` of `packages/ariadne/src`.

A regression gate runs commands in a temporary worktree of the base commit. That worktree has to go on every way out, also after a signal, and its removal must never reach another worktree. The trust in the configuration and the guard for committed text come with later slices, so both are functions that the caller passes.

Verify with `sh ariadne/scripts/test.sh -k regression:` and the other prefixes, and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout>`.
