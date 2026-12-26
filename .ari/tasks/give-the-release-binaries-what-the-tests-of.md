---
title: "Give the release binaries what the tests of sisyphus need"
pack: "basic"
scope:
  - .github/workflows/release.yml
  - .github/AGENTS.md
  - tools/scripts/**
lock:
  - .github/workflows/ci.yml
  - tools/github/**
  - tools/blood/**
  - sisyphus/**
  - atlas/**
criteria:
  - id: "AC-1"
    text: "Before a binary job of the release workflow runs the tests of its unit, it has the Bun and npm versions that CI uses, installed without a shared cache and without the dependencies of the workspace"
    checks: [tools]
checks:
  tools:
    run: bun test tools/scripts --parallel=4 --timeout 60000
    expect: pass
    timeout: 900
invariants:
  - bun check
  - bun biome check
budget:
  attempts: 3
---
The binary jobs run the tests of a unit before they build it. Those of atlas need only Blood. Those of sisyphus also start `bun`, for a stand-in registry, and `npm` 11 or 12, and the runners have no Bun and an older npm, so the first release of sisyphus would stop there.

Install only the two programs. The binary that is published is built in the same job, so nothing else that runs code from the registry, such as `bun install` with its lifecycle scripts, belongs in it.
