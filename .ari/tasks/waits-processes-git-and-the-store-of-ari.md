---
title: "Waits, processes, git and the store of ari in Blood"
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
depends: ["the-types-and-file-formats-of-ari-in"]
criteria:
  - id: "AC-1"
    text: "Every blocking wait hears SIGHUP, SIGINT and SIGTERM: it ends with a failure that runs the clean-ups on its way out, no further wait begins after it, a clean-up may still wait, and the program exits with 129, 130 or 143"
    checks: [waits]
  - id: "AC-2"
    text: "A command, its output, its limit and its end give the same outcome as in TypeScript, and no process of it is left running"
    checks: [children]
  - id: "AC-3"
    text: "The lock of a record is taken, waited for, broken and given back by the protocol of the TypeScript Ariadne, and of many processes of both versions only one at a time holds it"
    checks: [locks]
  - id: "AC-4"
    text: "The git helpers give the same answers, hashes and failures as in TypeScript for the repositories of its tests and for generated ones, and run the same git commands"
    checks: [git, recordings]
  - id: "AC-5"
    text: "The store reads, writes and refuses the files of .ari/ and of the state directory as in TypeScript, byte for byte, and the paths of the user and of ari are the same"
    checks: [store, paths, recordings]
  - id: "AC-6"
    text: "The Blood code passes the type check and lint with no finding, and ariadne/AGENTS.md states the design for signals and lists the functions for the slices that follow"
    checks: [blood, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  waits:
    run: "sh ariadne/scripts/test.sh -k wait:"
    expect: pass
    timeout: 900
  children:
    run: "sh ariadne/scripts/test.sh -k child:"
    expect: pass
    timeout: 900
  locks:
    run: "sh ariadne/scripts/test.sh -k lock:"
    expect: pass
    timeout: 900
  git:
    run: "sh ariadne/scripts/test.sh -k git:"
    expect: pass
    timeout: 900
  store:
    run: "sh ariadne/scripts/test.sh -k store:"
    expect: pass
    timeout: 900
  paths:
    run: "sh ariadne/scripts/test.sh -k path:"
    expect: pass
    timeout: 900
  recordings:
    run: "test -s ariadne/fixtures/typescript/git-answers.txt && test -s ariadne/fixtures/typescript/store-files.txt"
    expect: pass
    timeout: 30
  guides:
    run: "grep -q '## Waits and signals' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
Six lanes build on git, processes, locks and the files of `.ari/`. An interrupted ari must remove its temporary index, its worktrees and its locks, and some of these clean-ups run git themselves, so a handler for signals is not enough.

This task settles that every blocking wait goes through one place that also hears the signals, and adds `runner`, `process-identity`, `process-group`, `process-space`, `record-lock`, `repo`, `git-locations`, `store`, `private-files`, `temporary` and the paths of `packages/ariadne/src/services`.

Verify with `sh ariadne/scripts/test.sh -k wait:` and the other prefixes, and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout>`.
