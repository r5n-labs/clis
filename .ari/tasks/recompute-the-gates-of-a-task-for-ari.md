---
title: "Recompute the gates of a task for ari verify in Blood"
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
depends: ["read-the-history-of-a-task-for-ari"]
criteria:
  - id: "AC-1"
    text: "For the same commits and the same checkout both versions give the same report in every mode: the same tasks with the same gates, problems and attested gates, the same paths without a task and the same changes of the configuration, or they refuse with the same tag, message and hint"
    checks: [verify, recordings]
  - id: "AC-2"
    text: "A gate passes only when git or a command shows it now: designs, scopes and locked files are judged by the commits of the task, checks, invariants, regression and command gates run again, and evidence that does not fit the pack or the contract is a problem"
    checks: [verify, recordings]
  - id: "AC-3"
    text: "What only a person can say is never counted as recomputed: approvals and reviews are attested or missing, and signed decisions are checked against the signers that the range is judged by"
    checks: [verify, recordings]
  - id: "AC-4"
    text: "No command runs after one that changed the checkout, a command of a pack or a setup that the user did not trust never runs, and the output that a report shows keeps no secret, private data or terminal sequence"
    checks: [verify, recordings]
  - id: "AC-5"
    text: "ariadne/AGENTS.md names the parts of the recomputing and the function that gives the report, for the command that follows"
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
    run: "test -s ariadne/fixtures/typescript/verify-run-command.txt && test -s ariadne/fixtures/typescript/verify-run-scope.txt"
    expect: pass
    timeout: 30
  guides:
    run: "grep -q '### Recomputing' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
`ari verify` judges finished tasks by what git holds and not by what a record says about itself. This is the part that CI relies on, so an answer that is too kind is the worst mistake.

The task before this one reads the history. This one adds what follows from it to `ariadne/src/services/verify/`: which commits and paths belong to a task, whether they lie in its scope and leave its locked files alone, whether the evidence fits the pack and the contract, which gates can be recomputed and what they give now, what the decisions of people are worth, which paths of a range no task covers, and the report over all of it. The counterparts are `services/verify.ts`, `services/evidence-integrity.ts`, `services/task-changes.ts` and `checkout-state`, `context`, `coverage`, `decision-review`, `locked`, `people`, `public-output`, `recompute`, `reproduce`, `scope` and `task-plan` of `packages/ariadne/src/services/verify/`.

One task follows: the command itself with its rendering, and `--replay`.

Verify with `sh ariadne/scripts/test.sh -k verify:` and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout> -k verify:`.
