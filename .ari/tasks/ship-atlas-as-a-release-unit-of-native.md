---
title: "Ship atlas as a release unit of native binaries"
pack: "autonomous"
scope:
  - atlas/**
  - packages/atlas/**
  - .sisyphus/config.json
  - .argus/config.json
  - .github/AGENTS.md
  - .github/workflows/ci.yml
  - AGENTS.md
  - README.md
  - SECURITY.md
  - bun.lock
  - package.json
  - tsconfig.json
  - tools/AGENTS.md
  - tools/README.md
  - tools/builder/package-budgets.test.ts
  - tools/scripts/repository-units.test.ts
  - tools/scripts/repository-guide.test.ts
  - tools/scripts/workflows.test.ts
  - .ari/designs/ship-atlas-as-a-release-unit-of-native.md
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "The TypeScript `packages/atlas` is gone with its workspace entry in `bun.lock`, its `tsconfig.json` reference, the root scripts `atlas` and `atlas:dbg`, its CI build, smoke and launcher steps, its builder budget and its argus globs; nothing in the root files, `.github`, `.argus`, `tools` or `atlas` names `packages/atlas` any more, apart from changelog history. Its changelog is `atlas/CHANGELOG.md`, with the history up to 0.8.3 unchanged, and its logo is `atlas/assets/logo.svg`"
    checks: [retired, workflows]
  - id: "AC-2"
    text: "`.sisyphus/config.json` declares the unit `atlas`: `root` `atlas`, the members darwin-arm64, linux-x64, linux-arm64 and the launcher `@r5n/atlas` last, `prebuilt` running `atlas/scripts/pack.sh --binaries \"$SIS_PREBUILT_DIR\"`, and one version file for every file that records the version outside a member manifest: `atlas/package.blood` and `atlas/cli.blood`. Every location is in lockstep at the released version, and a test over the repository's own config fails when a file under a unit's root records the version without being declared, or when a declared file or pattern no longer matches it exactly once"
    checks: [units, pack]
  - id: "AC-3"
    text: "The next release takes `@r5n/atlas` from 0.8.x to 0.9.0: `sis check` lists it at 0.8.x, and the stones that sisyphus generates from the commits since the last release bump it by a minor and never by a major"
    checks: [next-release]
  - id: "AC-4"
    text: "On an unsupported system the launcher exits 1 with one line on stderr that names what it found and the supported platforms (macOS arm64, Linux x64 and arm64 with glibc): Intel macOS, Windows shells such as Git Bash, other systems and architectures, and Linux without the glibc loader that the binary needs, such as Alpine, where it no longer blames a missing package. On supported systems it behaves as before. The Blood CI job runs the launcher in a real Alpine container on both Linux runners"
    checks: [launcher, workflows]
  - id: "AC-5"
    text: "The linux-x64 release binary is built for the generic x86-64 baseline with Blood's documented `BLOOD_CPU=generic`, and the other platforms keep Blood's defaults; the Blood CI job runs the linux-x64 release binary on an emulated CPU without AVX. The README states the CPU and glibc that each Linux binary needs"
    checks: [units, workflows, docs]
  - id: "AC-6"
    text: "The guides and READMEs describe atlas as the released Blood package: how sisyphus releases the unit, that its version is never edited by hand, that a moved or new version location is updated under `units`, and every behaviour of 0.8 that the native atlas does not have"
    checks: [docs, workflows]
checks:
  retired:
    run: "test ! -e packages/atlas && test -f atlas/assets/logo.svg && grep -q '^# @r5n/atlas$' atlas/CHANGELOG.md && grep -q '0.8.3 (2026-12-23)' atlas/CHANGELOG.md && ! git grep -nF 'packages/atlas' -- AGENTS.md README.md SECURITY.md bun.lock package.json tsconfig.json .argus .github tools atlas ':!atlas/CHANGELOG.md' && bun install --frozen-lockfile"
    expect: pass
    timeout: 300
  units:
    run: bun test tools/scripts/repository-units.test.ts tools/scripts/release-units.test.ts --timeout 60000
    expect: pass
    timeout: 300
  next-release:
    run: "bun --silent sis check --json | jq -e '.packages[] | select(.name == \"@r5n/atlas\") | .version | startswith(\"0.8.\")' && bun --silent sis version --from-commits --dry-run --json | jq -e '(any(.stones[]; (.minor // []) | index(\"@r5n/atlas\"))) and (all(.stones[]; (.major // []) | index(\"@r5n/atlas\") | not))'"
    expect: pass
    timeout: 300
  workflows:
    run: bun test tools/scripts/workflows.test.ts tools/scripts/repository-guide.test.ts tools/builder/package-budgets.test.ts --timeout 60000
    expect: pass
    timeout: 900
  launcher:
    run: sh atlas/scripts/launcher-test.sh
    expect: pass
    timeout: 900
  suite:
    run: sh atlas/scripts/test.sh
    expect: pass
    timeout: 1800
  pack:
    run: sh atlas/scripts/pack.sh --dry-run
    expect: pass
    timeout: 900
  docs:
    run: "grep -q 'BLOOD_CPU=generic' atlas/docs/release.md && grep -q 'glibc 2[.]' atlas/README.md && grep -q 'Armv8.2' atlas/README.md && grep -q 'interactive menu' atlas/README.md && grep -q 'versionFiles' atlas/AGENTS.md && ! grep -qE 'nothing releases it yet|still release the TypeScript' atlas/docs/release.md"
    expect: pass
    timeout: 60
invariants:
  - bun check
  - bun biome check
  - bun run lint:size
budget:
  attempts: 4
---
Atlas is written in Blood under `atlas/`, but `@r5n/atlas` on npm is still the TypeScript 0.8 line from `packages/atlas`. This task makes the next release publish the native binaries: it retires the TypeScript package, declares the `atlas` release unit that #213 taught sisyphus to publish, makes the launcher honest on systems without a binary, and builds the linux-x64 binary for every x86-64 CPU.

Out of scope, for a follow-up: the two musl packages, whose npm names are already reserved, and Blood 0.0.20. `release.yml` and the release scripts of #213 stay unchanged. `packages/argus/docs/models.md` links to the old README; fixing it here would give argus a minor release of its own for one link, so it goes in a separate `docs(argus)` change.

A reviewer verifies it with the checks. `next-release` runs sisyphus itself on this branch's commits; `units` runs over the repository's own `.sisyphus/config.json`; `launcher` runs the launcher with stand-in `uname` commands, and CI adds a real Alpine container and an emulated CPU without AVX, which need a Linux host. The local Blood checks need Blood 0.0.19 (`BLOOD_TOOLCHAIN=0.0.19` when a newer `blood` is the default).
