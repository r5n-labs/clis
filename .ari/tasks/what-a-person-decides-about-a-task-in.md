---
title: "What a person decides about a task in Blood"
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
    text: "A proposal file is written, read, skipped with a warning, withdrawn and settled as in TypeScript, for the user alone, and a file that TypeScript refuses is refused with the same words"
    checks: [proposals, recordings]
  - id: "AC-2"
    text: "The code of a decision is the same as in TypeScript for the same view, and changes with every part of it"
    checks: [proposals, recordings]
  - id: "AC-3"
    text: "Whether a person can decide something about a task, and the state that the decision is frozen to, are those of TypeScript for each kind of decision and each status of a task"
    checks: [decisions, recordings]
  - id: "AC-4"
    text: "A decision about a task that changed after it was shown is refused before anything is signed, with the part that changed, and nothing is recorded"
    checks: [decisions, recordings]
  - id: "AC-5"
    text: "The rehearsal of a decision fails like the decision itself, and otherwise stops before the signature without a change to any file of ari"
    checks: [decisions, recordings]
  - id: "AC-6"
    text: "An interrupted wait while a proposal is settled is an interruption, not a warning"
    checks: [proposals]
  - id: "AC-7"
    text: "The Blood code passes the type check and lint with no finding, and the guide names the functions for the callers"
    checks: [blood, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  proposals:
    run: "sh ariadne/scripts/test.sh -k approvals-proposals:"
    expect: pass
    timeout: 900
  decisions:
    run: "sh ariadne/scripts/test.sh -k approvals-decisions:"
    expect: pass
    timeout: 900
  recordings:
    run: "test -s ariadne/fixtures/typescript/approvals-proposals.txt && test -s ariadne/fixtures/typescript/approvals-decisions.txt"
    expect: pass
    timeout: 30
  guides:
    run: "grep -q 'rehearse_decision' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---

The first part of `services/approvals` of `packages/ariadne`: `digest`, `proposal-schema`, `proposals`, `displayed`, `state`, `record` and `presence-signer`. What waits for a person (`items`, `inbox`, `choices`) and the commands `approve` and `propose` follow in tasks of their own.

The signer of a decision is data in Blood, not a function. So the guard of what the person saw is a field of `DecisionSigner`, and a rehearsal is a case of its own, which never holds a key.

Verify with `sh ariadne/scripts/test.sh -k approvals-`, and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout> -k approvals-`.
