---
title: "Package the Blood atlas for npm with per-platform binaries"
pack: "autonomous"
scope:
  - atlas/**
  - .ari/designs/package-the-blood-atlas-for-npm-with-per.md
lock:
  - packages/atlas/**
  - tools/**
  - .github/**
depends: [port-atlas-run-to-blood-with-signal-forwarding]
criteria:
  - id: "AC-1"
    text: "`atlas/npm/` holds four npm packages the esbuild way: `@r5n/atlas` (`atlas/npm/atlas/package.json`) with `bin.atlas` = `bin/atlas`, a tiny POSIX `sh` launcher, `files`, `license`, `repository`, `publishConfig.access` `public`, and `optionalDependencies` on `@r5n/atlas-darwin-arm64`, `@r5n/atlas-linux-x64` and `@r5n/atlas-linux-arm64` pinned to the exact same version; and one package per platform (`atlas/npm/atlas-<platform>/package.json`) whose `os` and `cpu` select macOS arm64, Linux x64 or Linux arm64 (`libc` glibc on Linux), whose only payload is `bin/atlas`, and which declares no scripts; every version equals `version` in `atlas/package.blood`, and the package.json files pass `bun biome check`"
    checks: [pack, launcher]
  - id: "AC-2"
    text: "The launcher `atlas/npm/atlas/bin/atlas` resolves its own path through any chain of symbolic links (as npm and `bun add -g` link it), picks the platform package from `uname -s` and `uname -m` (Darwin arm64, Linux x86_64, Linux aarch64 or arm64), finds its `bin/atlas` in the nested `node_modules/@r5n/` of `@r5n/atlas` or as a sibling under the same scope, and `exec`s it with every argument unchanged, so no launcher process stays between a caller and Atlas and signals and exit codes reach Atlas directly; an unsupported platform or a missing platform package exits 1 with a message naming the platform and the package to install; a test builds both layouts in a temporary directory with symlinked bins, checks `atlas --version`, argument passing with spaces and `--`, exit codes, and that `atlas run` started through the launcher reports the launcher's own PID as its child's parent"
    checks: [launcher]
  - id: "AC-3"
    text: "`atlas/scripts/pack.sh` stages the four packages under `atlas/.build/npm/`, copying the launcher, `atlas/README.md` and the repository `LICENSE`, and placing each platform binary at `bin/atlas` with mode 0755; binaries come from `--binaries <dir>` (files `atlas-darwin-arm64`, `atlas-linux-x64`, `atlas-linux-arm64`) or, without it, from a fresh `blood build` for the host; it refuses a version mismatch between any package.json and `atlas/package.blood` and a host binary whose `--version` differs; `--dry-run` runs `npm pack --dry-run --json` for every staged package and prints each package's name, version and files, skipping with a warning the platforms it has no binary for; without `--dry-run` it writes the tarballs to `atlas/.build/npm/tarballs/` and fails unless all three platform binaries were given; it never publishes"
    checks: [pack]
  - id: "AC-4"
    text: "`atlas/docs/release.md` writes down what the later release and CI step needs: building on native macOS arm64, Linux x64 and Linux arm64 runners with the pinned Blood 0.0.19 and Clang 16+ (cross-linking from macOS to Linux does not work with Blood 0.0.19), the binary size budget, the order of publishing (platform packages before `@r5n/atlas`), how sisyphus must version and tag `atlas/` instead of `packages/atlas` (the version lives in `atlas/package.blood` and the four package.json files), installing Blood in CI's Ariadne Verify job so the atlas tasks' checks can run there, and removing `packages/atlas` once the Blood package ships; `atlas/README.md` gains the install section for `bun add -g @r5n/atlas` and `npm install -g @r5n/atlas`, and `atlas/AGENTS.md` names the pack and launcher scripts"
    checks: [pack]
checks:
  pack:
    run: sh atlas/scripts/pack.sh --dry-run
    expect: pass
    timeout: 900
  launcher:
    run: sh atlas/scripts/launcher-test.sh
    expect: pass
    timeout: 900
invariants:
  - bun check
  - bun biome check
  - bun run lint:size
budget:
  attempts: 3
---
The Blood atlas ships as native executables, so npm distribution follows esbuild: a small `@r5n/atlas` package whose optional dependencies are one package per platform, each holding only that platform's binary, so `bun add -g @r5n/atlas` and `npm install -g @r5n/atlas` install just the binary the machine can run. Unlike esbuild's JavaScript shim, the launcher is a POSIX `sh` script that `exec`s the binary, because a JavaScript parent would stand between a caller and `atlas run` and break the signal behaviour the run task pins (a group signal would reach Atlas twice). There is no postinstall script, because `bun add -g` does not run an untrusted package's lifecycle scripts.

Constraints. This step builds the layout, the launcher and a local pack or dry-run script, and writes down what the release and CI wiring needs; it changes no workflow, no sisyphus code and nothing under `tools/`. Packing never publishes. Only targets Blood supports are packaged: macOS 15+ arm64, Linux x64 and Linux arm64.

A reviewer verifies it by running the checks, reading the launcher for its symlink and layout handling, and running `sh atlas/scripts/pack.sh --dry-run` to see the staged file lists; the docs say which binaries could be built on this machine.
