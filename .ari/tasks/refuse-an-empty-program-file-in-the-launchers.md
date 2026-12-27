---
title: "Refuse an empty program file in the launchers"
pack: "basic"
priority: "high"
labels: ["launchers", "packaging"]
scope:
  - atlas/npm/atlas/bin/atlas
  - sisyphus/npm/sisyphus/bin/sisyphus
  - hydra/npm/hydra/bin/hydra
  - argus/npm/argus/bin/argus
  - tools/blood/launcher-test.sh
  - atlas/AGENTS.md
lock:
  - .github/**
  - .sisyphus/**
  - packages/**
  - tools/scripts/**
  - "**/package.json"
depends: []
criteria:
  - id: "AC-1"
    text: "Each of the four launchers takes an empty program file for a missing one: it goes on looking further up, and otherwise says in one line that the package of the platform is not installed and ends with 1"
    checks: [launchers]
  - id: "AC-2"
    text: "The launchers still differ in their names only"
    checks: [packages]
  - id: "AC-3"
    text: "The launcher test starts every program with a home inside its temporary directory"
    checks: [launchers]
checks:
  launchers:
    run: for unit in atlas sisyphus hydra argus; do sh "$unit/scripts/launcher-test.sh" || exit 1; done
    expect: pass
    timeout: 1800
  packages:
    run: bun test tools/scripts/blood-packaging.test.ts --timeout 60000
    expect: pass
    timeout: 300
invariants:
  - bun biome check
budget:
  attempts: 3
---
An interrupted installation or a full disk can leave the program of a platform package empty and executable. The launchers check only that it is a file that may be started. dash, the `sh` of Debian and Ubuntu, runs an empty file as a script that succeeds, so the command does nothing and ends with 0: an `atlas run` in CI passes without its program, and a `sis` release step reports success.

The launcher of ariadne, which is not released yet, already has this check. A program that is damaged but not empty stays the business of the system, which refuses it with an error.
