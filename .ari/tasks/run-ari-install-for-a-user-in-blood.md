---
title: "Run ari install for a user in Blood"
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
depends: ["run-ari-install-for-a-project-in-blood", "install-ari-for-a-user-in-blood"]
criteria:
  - id: "AC-1"
    text: "For made-up homes and command lines ari install --scope user writes the same files, prints the same text and the same document and ends with the same exit code as in TypeScript, also with --dry-run and --check"
    checks: [installing, recordings]
  - id: "AC-2"
    text: "Without a terminal, inside an unattended run, with an option that belongs to a repository, or when a file cannot be read, nothing in the home changes, and the message is the one of TypeScript"
    checks: [installing, recordings]
  - id: "AC-3"
    text: "A person at a terminal sees the plan and is asked before anything is written, and nothing changes when they say no or give up"
    checks: [installing, recordings]
  - id: "AC-4"
    text: "Every test that installs for a user checks before each command line that the home lies inside its own temporary directory, on both sides, and in Blood a fence refuses every change outside of it"
    checks: [installing, homes]
  - id: "AC-5"
    text: "The Blood code passes the type check and lint with no finding, every wait goes through the platform, and ariadne/AGENTS.md describes the functions"
    checks: [blood, waits, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  installing:
    run: "sh ariadne/scripts/test.sh -k installing:"
    expect: pass
    timeout: 900
  recordings:
    run: "test -s ariadne/fixtures/typescript/installation-user.txt"
    expect: pass
    timeout: 30
  homes:
    run: "grep -q 'require_story_inside' ariadne/src/services/install/state_tests.blood && grep -q 'FencedFiles' ariadne/src/services/install/state_tests.blood && grep -q 'requireOwnHome' ariadne/scripts/reference-install.ts"
    expect: pass
    timeout: 30
  waits:
    run: "bun test ariadne/scripts/waits.test.ts --timeout 30000"
    expect: pass
    timeout: 120
  guides:
    run: "grep -q 'run_user_install' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 3
---
Port what a person types for `ari install --scope user`: `commands/install-user.ts` and `commands/install-user-render.ts` of `packages/ariadne`. The services that plan, write and check it are there since `install-ari-for-a-user-in-blood`.

`ari install --presence` and `ari uninstall` belong to the next task, so the first is still refused with a clear message.

A reviewer runs `sh ariadne/scripts/test.sh -k installing:` and reads the stories in `src/commands/install/install_user_tests.blood`. With the TypeScript checkout at hand, `sh ariadne/scripts/record.sh <checkout> -k installing:` compares fresh made-up homes.
