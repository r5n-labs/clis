---
title: "The update check and update --apply of ari in Blood"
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
depends: ["leases-locks-and-branches-of-ari-run-in"]
criteria:
  - id: "AC-1"
    text: "The registry, the versions, the cache and the switches of the update check give the answers of TypeScript, and both versions read each other's cache and state file"
    checks: [update]
  - id: "AC-2"
    text: "ari sends one request with curl, with the address, the User-Agent, the redirects and the limits of TypeScript, and no credentials of the user or of the registry reach it"
    checks: [update]
  - id: "AC-3"
    text: "The refresh starts once for several processes at the same moment, gives its child the environment of TypeScript, and leaves the lock to it"
    checks: [update]
  - id: "AC-4"
    text: "ari update --apply finds the package manager, refuses, runs it and goes on with the new ari as in TypeScript, and it also knows the packages of the native program"
    checks: [update]
  - id: "AC-5"
    text: "No test reaches a real registry or a real package manager: a test shows that the update check fails when the stand-in for the registry is missing, and never asks the real one"
    checks: [update]
  - id: "AC-6"
    text: "The Blood code passes the type check and lint with no finding, and ariadne/AGENTS.md lists the functions for the slices that follow"
    checks: [blood, guides]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  update:
    run: "sh ariadne/scripts/test.sh -k update:"
    expect: pass
    timeout: 900
  guides:
    run: "grep -q '## Updates' ariadne/AGENTS.md"
    expect: pass
    timeout: 30
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
This task adds `packages/ariadne/src/services/update/` and `commands/update*` to the Blood Ariadne: the daily check for a newer release, its cache and its switches, the request to the registry, and `ari update` with `--dry-run`, `--apply` and `--notify`. The command is not wired into the program yet, because the registry of commands is still missing.

Blood's own TLS has not been audited, so ari asks the registry with `curl`, as the plan of the port says.

No test may contact a real server or change anything outside its fixture. The registry of a test is a server on the loopback interface, and package managers are stand-ins on the search path of the fixture.

Verify with `sh ariadne/scripts/test.sh -k update:`, and compare with TypeScript again with `sh ariadne/scripts/record.sh <checkout> -k update:`.
