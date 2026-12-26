---
title: "Retire the TypeScript sisyphus and release the Blood one"
pack: "basic"
scope:
  - packages/sisyphus/**
  - sisyphus/**
  - atlas/AGENTS.md
  - atlas/docs/release.md
  - .sisyphus/config.json
  - package.json
  - bun.lock
  - tsconfig.json
  - biome.json
  - .gitignore
  - .github/workflows/ci.yml
  - .github/AGENTS.md
  - tools/scripts/**
  - tools/README.md
  - tools/AGENTS.md
  - docs/blood-layout.md
  - README.md
  - SECURITY.md
  - AGENTS.md
lock:
  - packages/argus/**
  - packages/ariadne/**
  - packages/core/**
  - packages/hydra/**
  - atlas/src/**
  - atlas/npm/**
  - clikit/**
  - .github/workflows/release.yml
  - .github/workflows/release-pr.yml
criteria:
  - id: "AC-1"
    text: "The next release of @r5n/sisyphus publishes the launcher and its three platform packages as one release unit that continues from the last released version, and every file that records the version is declared"
    checks: [tools, pack]
  - id: "AC-2"
    text: "This repository releases itself with the version of @r5n/sisyphus pinned in the catalog, which reads both release units"
    checks: [pinned, tools]
  - id: "AC-3"
    text: "The TypeScript package is gone, its README, docs, changelog, logo and schema live in sisyphus/, and a config that names the old schema address still finds the schema"
    checks: [retired, tools]
  - id: "AC-4"
    text: "The Blood CLI, its tests and its launcher pass with the released version, and the remaining TypeScript CLIs still build"
    checks: [blood, sisyphus, launcher, build]
checks:
  tools:
    run: bun test tools/scripts --parallel=4 --timeout 60000
    expect: pass
    timeout: 900
  pack:
    run: sh sisyphus/scripts/pack.sh --dry-run
    expect: pass
    timeout: 900
  pinned:
    run: bun sis check --json | jq -e '[.packages[].name] | index("@r5n/sisyphus") and index("@r5n/atlas")'
    expect: pass
    timeout: 120
  retired:
    run: test "$(git ls-files packages/sisyphus)" = packages/sisyphus/schema.json && test -f sisyphus/README.md && test -f sisyphus/CHANGELOG.md && test -f sisyphus/schema.json
    expect: pass
    timeout: 60
  blood:
    run: cd sisyphus && ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  sisyphus:
    run: sh sisyphus/scripts/test.sh
    expect: pass
    timeout: 1800
  launcher:
    run: sh sisyphus/scripts/launcher-test.sh
    expect: pass
    timeout: 900
  build:
    run: bun run build
    expect: pass
    timeout: 900
invariants:
  - bun check
  - bun biome check
budget:
  attempts: 3
---
The Blood sisyphus has every feature of `packages/sisyphus` and is packed in CI, but the TypeScript package still owns the name `@r5n/sisyphus`. A release unit may not share its name with a workspace package, so retire the TypeScript package and declare the unit, as #227 did for atlas.

The repository released itself with the TypeScript sources. From now on `bun sis` runs the published `@r5n/sisyphus` at the exact version in the catalog, so a change to sisyphus cannot break the release that ships it.

The unit stands at the last released version, because sisyphus derives the next one from it. Projects name `packages/sisyphus/schema.json` on `develop` as their `$schema`; that file stays and refers to the new one.
