---
title: "Retire the TypeScript argus and release the Blood one"
pack: "basic"
priority: "high"
labels: ["argus"]
scope:
  - packages/argus/**
  - argus/**
  - patches/**
  - .sisyphus/config.json
  - .argus/config.json
  - .github/workflows/ci.yml
  - .github/AGENTS.md
  - package.json
  - bun.lock
  - tsconfig.json
  - tools/scripts/**
  - tools/builder/**
  - tools/README.md
  - tools/AGENTS.md
  - docs/blood-layout.md
  - README.md
  - SECURITY.md
  - AGENTS.md
lock:
  - packages/ariadne/**
  - packages/core/**
  - packages/hydra/**
  - packages/sisyphus/**
  - atlas/**
  - hydra/**
  - sisyphus/**
  - clikit/**
  - argus/native/**
  - .github/workflows/release.yml
  - .github/workflows/release-pr.yml
depends: []
criteria:
  - id: "AC-1"
    text: "The next release of @r5n/argus publishes the launcher and its three platform packages as one release unit that continues from the last TypeScript release, and every file that records the version is declared"
    checks: [tools, pack, unit]
  - id: "AC-2"
    text: "The TypeScript package is gone with everything that only it needed: its scripts, its CI steps, its dependencies and the patch of one of them; its README, guides, changelog, logo and schema live in argus/, and a config that names the old schema address still finds the schema"
    checks: [retired, tools]
  - id: "AC-3"
    text: "A person who updates finds in the README and in docs/upgrading.md what changes, which platforms have a binary, and that Windows, Intel Macs and musl-based Linux stay on 0.7; every link in the documents of argus leads somewhere"
    checks: [tools, guides]
  - id: "AC-4"
    text: "A global install of the TypeScript Argus updates to the packed packages with Bun and with npm, and the program then works without Bun in the project that the TypeScript Argus set up"
    checks: [upgrade, launcher]
  - id: "AC-5"
    text: "A release binary reads one file of every language and format, plans a change against a base revision and writes the HTML page, and CI runs that on a CPU without AVX"
    checks: [smoke, tools]
  - id: "AC-6"
    text: "This repository still plans its own argus questions with bun argus, and the remaining TypeScript CLI still builds"
    checks: [tools, build]
  - id: "AC-7"
    text: "The Blood Argus and its viewer pass their tests at the released version"
    checks: [blood, argus, viewer]
checks:
  tools:
    run: bun test tools --parallel=4 --timeout 60000
    expect: pass
    timeout: 900
  pack:
    run: sh argus/scripts/pack.sh --dry-run
    expect: pass
    timeout: 900
  unit:
    run: bun sis check --json | jq -e '[.packages[] | select(.name == "@r5n/argus")] | length == 1'
    expect: pass
    timeout: 120
  retired:
    run: test "$(git ls-files packages/argus patches)" = packages/argus/schema.json && test -f argus/CHANGELOG.md && test -f argus/schema.json && test -f argus/assets/logo.svg && ! grep -qE 'gettext-parser|tree-sitter' package.json bun.lock
    expect: pass
    timeout: 60
  guides:
    run: for guide in ariadne configuration execution models review source-and-context upgrading; do test -f "argus/docs/$guide.md" || exit 1; done; grep -q 'docs/upgrading.md' argus/README.md
    expect: pass
    timeout: 60
  upgrade:
    run: sh argus/scripts/upgrade-test.sh
    expect: pass
    timeout: 900
  launcher:
    run: sh argus/scripts/launcher-test.sh
    expect: pass
    timeout: 900
  smoke:
    run: sh argus/scripts/build-release.sh argus/.build/smoke/argus && sh argus/scripts/smoke-test.sh argus/.build/smoke/argus
    expect: pass
    timeout: 900
  build:
    run: bun run build
    expect: pass
    timeout: 900
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  argus:
    run: sh argus/scripts/test.sh
    expect: pass
    timeout: 1800
  viewer:
    run: bun test argus/viewer --timeout 30000
    expect: pass
    timeout: 600
invariants:
  - bun check
  - bun biome check
  - bun run lint:size
budget:
  attempts: 3
---
The Blood argus has every feature of `packages/argus`, but the TypeScript package still owns the name `@r5n/argus`. A release unit may not share its name with a workspace package, so retire the TypeScript package and declare the unit, as was done for atlas, sisyphus and hydra.

The unit stands at the last TypeScript release, 0.7.5, because sisyphus derives the next one from it. Below 1.0.0 a minor version may drop platforms, as atlas and sisyphus did, so the commit that retires the package is a plain `feat(argus):` and the next release is 0.8.0. Its body, the README and `docs/upgrading.md` say what a person loses: Windows, Intel Macs and musl-based Linux stay on 0.7.

The release tool counts a commit for every package whose files it touches. Nothing here may change atlas, hydra, sisyphus, ariadne or cli-core.

Checking a diff with the repository's own questions must stay possible without a Blood toolchain, so `bun argus` runs the published Argus that the catalog pins, as `bun sis` does.

No test may call a model or reach a provider. The upgrade test installs from a registry on the loopback address into a temporary prefix.
