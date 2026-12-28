---
title: "The review copy and the answers of argus in Blood"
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
depends: ["the-parts-of-the-gates-of-ari-in"]
criteria:
  - id: "AC-1"
    text: "The copy for a reviewer holds the files of the change with the same names, contents and links as in TypeScript, and the same settings of agents, instructions and launchers are withheld"
    checks: [review, recordings]
  - id: "AC-2"
    text: "The reviewer gets a repository of its own; the copy, its worktree and its entry in the repository are gone after success, failure and a signal, and a change inside the copy is noticed"
    checks: [review]
  - id: "AC-3"
    text: "The output of argus, its candidates, the answers to them and the verdict of a reviewer are read as in TypeScript, and what cannot be read is never taken for a pass"
    checks: [review]
  - id: "AC-4"
    text: "The prompt of a reviewer is the same byte for byte as in TypeScript for long and short inputs"
    checks: [review]
  - id: "AC-5"
    text: "argus runs only where its state cannot change the tree under review, with the reasons and hints of TypeScript"
    checks: [review]
  - id: "AC-6"
    text: "The Blood code passes the type check and lint with no finding, and the guide lists the functions for the slice that runs the review"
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
    run: "test -s ariadne/fixtures/typescript/review-copies.txt && test -s ariadne/fixtures/typescript/review-prompts.txt"
    expect: pass
    timeout: 30
  guides:
    run: "grep -q '^## Reviews' ariadne/AGENTS.md"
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
A reviewer is an agent that reads a change it must not trust: the change itself could bring settings, instructions or programs for the reviewer. `services/review/copy.ts` of `packages/ariadne/src` therefore lays out a copy without them. This task ports that copy, the reader of argus's output, its candidates and answers, the verdict and the prompt.

Starting the reviewer and argus needs the processes of agents and the trust in the configuration, which come with later slices. Nothing here starts either of them.

Verify with `sh ariadne/scripts/test.sh -k review:`, and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout> -k review:`.
