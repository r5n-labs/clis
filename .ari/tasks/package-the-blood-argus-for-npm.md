---
title: "Package the Blood argus for npm"
pack: "basic"
priority: "high"
labels: ["blood-port", "argus"]
scope:
  - argus/release.conf
  - argus/npm/**
  - argus/scripts/**
  - argus/AGENTS.md
  - argus/README.md
  - argus/THIRD_PARTY_NOTICES.md
  - tools/blood/pack.sh
  - tools/scripts/blood-packaging.test.ts
  - tools/scripts/blood-install.test.ts
  - tools/AGENTS.md
  - .github/workflows/ci.yml
  - .github/AGENTS.md
lock:
  - argus/src/**
  - argus/native/**
  - atlas/**
  - sisyphus/**
  - hydra/**
  - clikit/**
  - packages/**
  - .sisyphus/config.json
  - .github/workflows/release.yml
  - .github/workflows/release-pr.yml
depends: []
criteria:
  - id: "AC-1"
    text: "The launcher of argus passes arguments, exit codes, the environment and the process through in npm, Bun, pnpm-like and hoisted layouts, and names the supported platforms on every other system"
    checks: [launcher]
  - id: "AC-2"
    text: "The release binary stays within a budget that leaves room for the grammars, the planner and `argus run`, and npm packs the launcher and the three platform packages with exactly the expected files; every package that holds or installs the binary carries the licences of the code compiled into it"
    checks: [pack, tools]
  - id: "AC-3"
    text: "A global install of the TypeScript @r5n/argus that is updated with npm or with Bun runs the native program without Bun on PATH, leaves nothing of the former bundle, and reads the configuration that the TypeScript Argus wrote without changing it"
    checks: [upgrade]
  - id: "AC-4"
    text: "The packages of atlas, sisyphus and hydra are packed as before"
    checks: [others, tools]
  - id: "AC-5"
    text: "The Blood job of CI tests the launcher, builds the release binary within its budget, runs the upgrade and packs argus on macOS arm64, Linux x64 and Linux arm64"
    checks: [tools]
checks:
  launcher:
    run: sh argus/scripts/launcher-test.sh
    expect: pass
    timeout: 900
  pack:
    run: sh argus/scripts/pack.sh --dry-run
    expect: pass
    timeout: 900
  upgrade:
    run: sh argus/scripts/upgrade-test.sh
    expect: pass
    timeout: 900
  others:
    run: sh atlas/scripts/pack.sh --dry-run && sh sisyphus/scripts/pack.sh --dry-run && sh hydra/scripts/pack.sh --dry-run
    expect: pass
    timeout: 1800
  tools:
    run: bun test tools --parallel=4 --timeout 60000
    expect: pass
    timeout: 900
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
invariants:
  - bun check
  - bun biome check
  - bun run lint:size
budget:
  attempts: 3
---
The command line of the Blood argus is finished apart from `run` and `report`, but nothing packs it. Add what atlas, sisyphus and hydra have: `release.conf`, the launcher package `@r5n/argus` with the platform packages `@r5n/argus-darwin-arm64`, `@r5n/argus-linux-x64` and `@r5n/argus-linux-arm64`, the scripts that call `tools/blood/`, and the steps of the Blood job in CI.

Nothing is released here. `packages/argus` still owns the name `@r5n/argus`, a release unit may not share its name with a workspace package, and `.sisyphus/config.json` does not change. So the README and the schema are packed from `packages/argus`, as sisyphus did before its switch.

Argus is the first Blood CLI that compiles third-party C into its binary, and the MIT licence of tree-sitter and of the grammars asks for its notice in every copy. The shared `pack.sh` gets an optional setting for that file and changes nothing for a CLI that does not set it.

The upgrade test needs no network: a registry on the loopback address serves the packed tarballs and a stand-in with the shape of the published TypeScript package. `run` and `report` are not finished, so the test uses `--version`, `--help`, `init` and `config`.
