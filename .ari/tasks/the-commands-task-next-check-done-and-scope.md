---
title: "The commands task, next, check, done and scope in Blood"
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
depends: ["keep-the-question-beside-its-answer-in-the"]
criteria:
  - id: "AC-1"
    text: "Each command gives the document, the text, the warnings and the exit code of TypeScript in stories that take tasks from a title to done"
    checks: [work]
  - id: "AC-2"
    text: "ari task refuses every combination of its options that TypeScript refuses, with the same message, hint and exit code"
    checks: [work]
  - id: "AC-3"
    text: "check, scope and done refuse a record whose base is no full hash, and git writes no file"
    checks: [work]
  - id: "AC-4"
    text: "The program runs these commands and ari approve and ari propose, and reads, describes and refuses their words as TypeScript does"
    checks: [cli, described]
  - id: "AC-5"
    text: "The guide says how the program calls the commands"
    checks: [guide]
  - id: "AC-6"
    text: "The Blood code passes the type check and lint with no finding"
    checks: [blood]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  work:
    run: "sh ariadne/scripts/test.sh -k work:"
    expect: pass
    timeout: 1200
  cli:
    run: "sh ariadne/scripts/test.sh -k cli:"
    expect: pass
    timeout: 1200
  described:
    run: "sh ariadne/scripts/test.sh -k 'decide: the commands of tasks'"
    expect: pass
    timeout: 900
  guide:
    run: "grep -q 'run_done()' ariadne/AGENTS.md && grep -q 'commands/options.blood' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---

The five commands that lead a task from a title to done, and the way to them and to `ari approve` and `ari propose` from the command line. Every story runs its command lines through the parser and the dispatch of the program.

Verify with `sh ariadne/scripts/test.sh -k work:` and `-k cli:`, and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout> -k work:`.
