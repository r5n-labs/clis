---
title: "What waits for a person in Blood"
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
depends: ["what-a-person-decides-about-a-task-in"]
criteria:
  - id: "AC-1"
    text: "The decisions that wait for a person in all working trees of a repository, their order, texts, codes and commands are those of TypeScript"
    checks: [inbox, recordings]
  - id: "AC-2"
    text: "The working tree that holds a task is the one that TypeScript finds, and what cannot be read is the same warning"
    checks: [inbox, recordings]
  - id: "AC-3"
    text: "Commands that nobody trusts are listed once for all working trees that have the same, as in TypeScript"
    checks: [inbox, recordings]
  - id: "AC-4"
    text: "What a person picks from the list, by code or one by one, is refused or put into the order of recording as in TypeScript"
    checks: [inbox, recordings]
  - id: "AC-5"
    text: "The list leaves out a question of a task that is done on the default branch, and nothing else; in doubt it shows the question"
    checks: [inbox]
  - id: "AC-6"
    text: "A signal while the working trees are read is an interruption, never a shorter list"
    checks: [inbox]
  - id: "AC-7"
    text: "The Blood code passes the type check and lint with no finding, and the guide names the functions for the callers and the rule about a failure inside the arguments of try"
    checks: [blood, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  inbox:
    run: "sh ariadne/scripts/test.sh -k approvals-inbox:"
    expect: pass
    timeout: 1200
  recordings:
    run: "test -s ariadne/fixtures/typescript/approvals-inbox.txt && test -s ariadne/fixtures/typescript/approvals-trees.txt && test -s ariadne/fixtures/typescript/approvals-looks.txt"
    expect: pass
    timeout: 30
  guides:
    run: "grep -q 'listed_inbox' ariadne/AGENTS.md && grep -q 'leaves the function' ariadne/AGENTS.md && grep -q 'refs/remotes/origin/HEAD' ariadne/docs/changes-from-ts.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---

The second part of `services/approvals` of `packages/ariadne`: `items`, `inbox` and `choices`. The commands `approve` and `propose`, which show the list and record what a person picked, follow in a task of their own.

One difference is wanted: the list leaves out the questions of tasks that are done on the default branch. `collect_inbox` stays as in TypeScript, so a code and `--answer` still reach such a question.

Verify with `sh ariadne/scripts/test.sh -k approvals-inbox:`, and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout> -k approvals-inbox:`.
