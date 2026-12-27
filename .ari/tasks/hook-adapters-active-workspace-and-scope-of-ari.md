---
title: "Hook adapters, active workspace and scope of ari in Blood"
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
depends: ["journal-history-and-settings-files-of-ari-in"]
criteria:
  - id: "AC-1"
    text: "The agents that ari knows, their events, registrations and handlers, the reading of their payloads and the answers to them are the same as in TypeScript, for every adapter and for generated payloads"
    checks: [hook, recordings]
  - id: "AC-2"
    text: "The active task of a working tree is opened, and refused, as in TypeScript, and `check_scope` gives the same report for every case of its tests: renamed, deleted, linked, ignored and submodule paths, paths that differ in case, a finishing commit, and files of ari itself"
    checks: [scope, recordings]
  - id: "AC-3"
    text: "The projects that govern a path are found as in TypeScript: nested repositories, worktrees, submodules, links, a home directory with ari's own state, and repositories that git cannot read"
    checks: [project, recordings]
  - id: "AC-4"
    text: "The Blood code passes the type check and lint with no finding, and ariadne/AGENTS.md lists the functions for the slices that follow"
    checks: [blood, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  hook:
    run: "sh ariadne/scripts/test.sh -k hook:"
    expect: pass
    timeout: 900
  scope:
    run: "sh ariadne/scripts/test.sh -k scope:"
    expect: pass
    timeout: 900
  project:
    run: "sh ariadne/scripts/test.sh -k project:"
    expect: pass
    timeout: 900
  recordings:
    run: "test -s ariadne/fixtures/typescript/hook-adapters.txt && test -s ariadne/fixtures/typescript/scope-answers.txt"
    expect: pass
    timeout: 30
  guides:
    run: "grep -q 'check_scope' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
The workflow, the run and the set-up of ari in Blood wait for the list of agents, the active workspace and the scope check. The scope check decides which files a task may change, so a different answer lets an agent change what its task does not cover.

This task adds `hooks/{types,adapters,payload,active,scope,projects}` and the lookup by name of `hooks/registry` of `packages/ariadne/src/services`. The installation of the hooks follows in a task of its own; the shell policy and the texts of a session belong to later slices.

Verify with `sh ariadne/scripts/test.sh -k scope:` and the other prefixes, and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout>`.
