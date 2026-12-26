---
title: "Split shell commands into words for ari in Blood"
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
depends: ["read-ssh-signatures-keys-and-signer-lists-for"]
criteria:
  - id: "AC-1"
    text: "A command line gives the same commands as in TypeScript, with the same words, inputs, outputs, documents, separators and marks: quotes, escapes, $'..', substitutions, here-documents, comments, redirections, line continuations, Unicode spaces and constructs that are not closed, chosen and generated"
    checks: [shell, recordings]
  - id: "AC-2"
    text: "Braces give the same words as in TypeScript, or are left alone where TypeScript would never end, and docs/changes-from-ts.md says so"
    checks: [shell, changes]
  - id: "AC-3"
    text: "What a command passes on to a later one, which program reads what it wrote, and the tokens of a text are the same as in TypeScript for command lines that TypeScript has placed"
    checks: [shell, recordings]
  - id: "AC-4"
    text: "Long and deeply nested command lines are read without a limit that would let a command pass, and in a time that grows with their length"
    checks: [shell]
  - id: "AC-5"
    text: "The Blood code passes the type check and lint with no finding, and ariadne/AGENTS.md names the functions for the parts that follow"
    checks: [blood, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  shell:
    run: "sh ariadne/scripts/test.sh -k shell:"
    expect: pass
    timeout: 900
  recordings:
    run: "test -s ariadne/fixtures/typescript/shell-commands.txt && test -s ariadne/fixtures/typescript/shell-flows.txt"
    expect: pass
    timeout: 30
  changes:
    run: "grep -q '## Shell commands' ariadne/docs/changes-from-ts.md"
    expect: pass
    timeout: 30
  guides:
    run: "grep -q '## Shell commands' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
The hook of ari stops commands of an agent that would write where it may not, or that only a person may run. It first splits the command line into commands and words, so a word that Blood splits in another way than TypeScript is a hole.

This task adds `ariadne/src/domain/shell/` with the counterparts of `shell-words.ts`, `shell-braces.ts` and `shell-flow.ts`, and of the few functions of `shell-places.ts` and `shell-writes.ts` that the flow calls and that touch neither files nor git. What a command does to paths, and where it runs, is a later slice.

Verify with `sh ariadne/scripts/test.sh -k shell:` and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout> -k shell:`.
