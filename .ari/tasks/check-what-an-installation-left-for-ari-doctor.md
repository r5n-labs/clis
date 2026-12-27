---
title: "Check what an installation left for ari doctor in Blood"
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
depends: ["the-commands-task-next-check-done-and-scope"]
criteria:
  - id: "AC-1"
    text: "The checks of the settings, their trust, the targets of an installation, what ari 0.7 left, the leftovers of an interrupted run, the memory import, the local knowledge, the programs of agents, the permission for agents and the ari on PATH give the names, states, texts and hints of TypeScript, whole and damaged"
    checks: [doctor-setup]
  - id: "AC-2"
    text: "Every story refuses a home outside its fixture on the Blood and on the TypeScript side before a check looks there, and the checks change no file"
    checks: [doctor-setup]
  - id: "AC-3"
    text: "An interrupted git ends the look for leftovers and is no answer"
    checks: [doctor-setup]
  - id: "AC-4"
    text: "The guide says which function answers for each check"
    checks: [guide]
  - id: "AC-5"
    text: "The Blood code passes the type check and lint with no finding"
    checks: [blood]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  doctor-setup:
    run: "sh ariadne/scripts/test.sh -k 'doctor-setup: '"
    expect: pass
    timeout: 1200
  guide:
    run: "grep -q 'check_leftovers' ariadne/AGENTS.md && grep -q 'check_executable' ariadne/AGENTS.md && grep -q 'coverage_checks' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---

This ports the files `configuration`, `integrations`, `legacy`, `leftovers`, `memory-import`, `agent-binaries`, `agent-approvals` and `executable` of `packages/ariadne/src/services/doctor/`. The other checks, the report that puts all of them together and the command `ari doctor` belong to the task about the state of a repository and the one after it.

The checks look at the home of the user, so every story runs in the tree of the installation stories, whose home and search path are its own. A recording holds no words of git or of the operating system that differ between machines.

Compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout> -k 'doctor-setup: '`.
