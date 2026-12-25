---
title: "Package the Blood CLIs for npm with shared scripts"
pack: "basic"
scope:
  - tools/blood/**
  - tools/AGENTS.md
  - tools/scripts/release-units.ts
  - tools/scripts/release-units.test.ts
  - tools/scripts/release-workflow-units.test.ts
  - tools/scripts/repository-units.test.ts
  - tools/scripts/blood-install.test.ts
  - tools/scripts/blood-packaging.test.ts
  - atlas/release.conf
  - atlas/scripts/**
  - atlas/docs/release.md
  - atlas/AGENTS.md
  - sisyphus/release.conf
  - sisyphus/scripts/**
  - sisyphus/npm/**
  - sisyphus/AGENTS.md
  - .github/workflows/ci.yml
  - .github/AGENTS.md
  - AGENTS.md
lock:
  - atlas/npm/**
  - atlas/src/**
  - sisyphus/src/**
  - clikit/**
  - packages/**
  - .github/workflows/release.yml
criteria:
  - id: "AC-1"
    text: "The launchers of atlas and sisyphus pass arguments, exit codes, the environment and the process through in npm, Bun, pnpm-like and hoisted layouts, and name the supported platforms on every other system"
    checks: [launchers]
  - id: "AC-2"
    text: "Each CLI builds a release binary within its own budget and npm packs its packages with exactly the expected files, with one implementation of the scripts"
    checks: [pack-atlas, pack-sisyphus]
  - id: "AC-3"
    text: "The release plan takes each unit's budget from its release.conf, the launchers differ only in the names of their CLI, and CI tests, builds and packs both CLIs on all three platforms"
    checks: [tools]
checks:
  launchers:
    run: sh atlas/scripts/launcher-test.sh && sh sisyphus/scripts/launcher-test.sh
    expect: pass
    timeout: 900
  pack-atlas:
    run: sh atlas/scripts/pack.sh --dry-run
    expect: pass
    timeout: 900
  pack-sisyphus:
    run: sh sisyphus/scripts/pack.sh --dry-run
    expect: pass
    timeout: 900
  tools:
    run: bun test tools/scripts --timeout 60000
    expect: pass
    timeout: 900
invariants:
  - bun check
  - bun biome check
budget:
  attempts: 3
---
Atlas has the only packaging scripts, with its name written into them, and four more CLIs will need the same. Move them to `tools/blood/`, give each CLI a `release.conf` with its name, budget and extra files, and add the four npm packages of sisyphus.

Sisyphus is packed but not released here: `packages/sisyphus` still owns the name `@r5n/sisyphus`, and `.sisyphus/config.json` does not change.
