---
title: "Read the history of a task for ari verify in Blood"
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
depends: ["confirm-the-presence-of-a-person-for-ari"]
criteria:
  - id: "AC-1"
    text: "For the same commits both versions judge the same range and the same tasks, in every mode, or refuse with the same tag, message and hint"
    checks: [verify, recordings]
  - id: "AC-2"
    text: "A record, a contract, a base or an accepted change that somebody forged after the start or the finish of a task is named with the words of TypeScript, and so is a done task whose record is gone, was replaced or is no longer done"
    checks: [verify, recordings]
  - id: "AC-3"
    text: "The rules for a range come from the commit that it is compared with; a configuration there that cannot be read is refused with VerifyRefConfigInvalid and never counts as no rule"
    checks: [verify, recordings]
  - id: "AC-4"
    text: "The pack and the configuration that a task is compared with are the ones that its record froze, from the same commit as in TypeScript"
    checks: [verify, recordings]
  - id: "AC-5"
    text: "The report of ari verify has its types and its JSON document, and ariadne/AGENTS.md names them and the functions for the parts that follow"
    checks: [verify, guides]
  - id: "AC-6"
    text: "The Blood code passes the type check and lint with no finding"
    checks: [blood]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  verify:
    run: "sh ariadne/scripts/test.sh -k verify:"
    expect: pass
    timeout: 1800
  recordings:
    run: "test -s ariadne/fixtures/typescript/verify-history.txt"
    expect: pass
    timeout: 30
  guides:
    run: "grep -q '## Verify' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
`ari verify` judges finished tasks by what git holds and not by what a record says about itself. This is the part that CI relies on, so an answer that is too kind is the worst mistake.

This task adds the reading of history to `ariadne/src/services/verify/`: which commits a run judges and by whose rules, which tasks they touch, what the start of a task and the changes that a person accepted froze, where a record left that, which done tasks went missing, and which pack and configuration a task is compared with. The counterparts are `authority`, `base`, `commit-paths`, `config-changes`, `deleted`, `finished-change`, `local`, `ref-config`, `reference`, `selection` and `stage-contract` of `packages/ariadne/src/services/verify/`, and `services/finished-gates.ts`. It also names the types of the report.

Two tasks follow: recomputing the gates, then the report with `--replay` and the command itself.

Verify with `sh ariadne/scripts/test.sh -k verify:` and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout> -k verify:`.
