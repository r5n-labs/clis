---
title: "Trust the commands of a repository for ari in Blood"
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
depends: ["follow-the-brace-fix-and-bound-the-nesting"]
criteria:
  - id: "AC-1"
    text: "A configuration that changed, stands in a copy, a clone or a moved checkout, claims the git directory of another checkout, or whose record cannot be read is not trusted, and nothing of it runs"
    checks: [trust]
  - id: "AC-2"
    text: "The digest over what a repository would run, and the commands with their models and variables that a person sees, are the same as in TypeScript for chosen and generated configurations and packs"
    checks: [trust, recordings]
  - id: "AC-3"
    text: "Granting, withdrawing and carrying trust leave the same records, byte for byte and with the same permissions, as TypeScript, and each version accepts and withdraws what the other one granted"
    checks: [trust, recordings]
  - id: "AC-4"
    text: "A person at a terminal is asked with the answer no preselected, hidden characters are shown, and only a yes writes a record; without a terminal and in JSON mode nobody is asked"
    checks: [trust]
  - id: "AC-5"
    text: "The report of the trust mode of ari approve, its text and the report of a withdrawal are the same as in TypeScript"
    checks: [trust, recordings]
  - id: "AC-6"
    text: "The Blood code passes the type check and lint with no finding, and ariadne/AGENTS.md names the functions for the parts that follow"
    checks: [blood, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  trust:
    run: "sh ariadne/scripts/test.sh -k trust:"
    expect: pass
    timeout: 900
  recordings:
    run: "test -s ariadne/fixtures/typescript/trust-subjects.txt && test -s ariadne/fixtures/typescript/trust-story.txt"
    expect: pass
    timeout: 30
  guides:
    run: "grep -q '## Trust' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
The configuration and the packs of a repository name commands that ari starts. A person trusts them once for each repository on a machine, and ari runs none of them before. This is the code that decides it, so a difference is a way for a repository to run a command that nobody has seen.

This task adds `ariadne/src/services/trust/` with the counterparts of `record.ts`, `repository.ts`, `subject.ts`, `status.ts`, `guard.ts` and `carry.ts`, and `ariadne/src/commands/trust_mode.blood`, which `ari approve --config` calls once that command is there. The records keep their form, because both versions use one directory for a while.

No test reads or writes the records of the person who runs it: every fixture has a home of its own.

Verify with `sh ariadne/scripts/test.sh -k trust:` and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout> -k trust:`.
