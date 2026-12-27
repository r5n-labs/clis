---
title: "Package the Blood ariadne for npm"
pack: "basic"
priority: "high"
labels: ["blood-port", "ariadne"]
scope:
  - ariadne/npm/**
  - ariadne/release.conf
  - ariadne/scripts/**
  - ariadne/src/services/update/**
  - ariadne/src/commands/update_tests.blood
  - ariadne/src/testing/**
  - ariadne/AGENTS.md
  - ariadne/README.md
  - ariadne/docs/**
lock:
  - packages/**
  - clikit/**
  - tools/**
  - argus/**
  - atlas/**
  - hydra/**
  - sisyphus/**
  - .github/**
  - .sisyphus/config.json
depends: []
criteria:
  - id: "AC-1"
    text: "The commands ari and ariadne start the program of the platform package as a plain file, through a link and through a link to a link, in the layouts of npm, Bun, pnpm and a hoisted workspace, also after the installation was moved to another directory, and pass on arguments, environment, exit code and process; in the layouts that npm and Bun make for a global install the launcher starts no other program on the way"
    checks: [launcher]
  - id: "AC-2"
    text: "On a platform without a program, on Linux without glibc and in an install without the optional packages, every command and every hook ends with exit code 1 and one line on stderr that says what is missing and what to do"
    checks: [launcher]
  - id: "AC-3"
    text: "An ari run that the TypeScript Ariadne started before an update can start its workers afterwards: dist/cli.js becomes the native program in the same process, with the same parent, arguments, streams and environment, and with the signals as a program finds them that a shell starts"
    checks: [entry, upgrade]
  - id: "AC-4"
    text: "A global install of the TypeScript @r5n/ariadne that is updated with npm or with Bun runs the native program under both names without Bun on PATH, and the native ari finds the package manager that installed it and updates itself through it, with real package managers against a registry on this machine"
    checks: [upgrade, update]
  - id: "AC-5"
    text: "The release binary stays within its budget, answers for itself, and npm packs the launcher and the three platform packages with exactly the expected files"
    checks: [pack, smoke]
checks:
  launcher:
    run: sh ariadne/scripts/launcher-test.sh
    expect: pass
    timeout: 900
  entry:
    run: sh ariadne/scripts/entry-test.sh bun
    expect: pass
    timeout: 300
  pack:
    run: sh ariadne/scripts/pack.sh --dry-run
    expect: pass
    timeout: 900
  smoke:
    run: sh ariadne/scripts/build-release.sh ariadne/.build/smoke/ariadne && sh ariadne/scripts/smoke-test.sh ariadne/.build/smoke/ariadne
    expect: pass
    timeout: 900
  upgrade:
    run: sh ariadne/scripts/upgrade-test.sh
    expect: pass
    timeout: 900
  update:
    run: "sh ariadne/scripts/test.sh -k update:"
    expect: pass
    timeout: 1200
  blood:
    run: "~/.blood/bin/blood check && ~/.blood/bin/blood lint"
    expect: pass
    timeout: 900
invariants:
  - bun check
  - bun biome check
  - bun run lint:size
budget:
  attempts: 3
---
Give the Blood ariadne what argus has: the npm package `@r5n/ariadne` with the commands `ari` and `ariadne`, three platform packages, `release.conf`, and the scripts that build, pack and test them. Nothing is published and no release unit is added: `packages/ariadne` still owns the name, and the switch comes later.

Two things differ from the other CLIs. The launcher runs in front of every hook of an agent, so it asks the file system instead of starting `uname`, `dirname` and `readlink`. And `dist/cli.js` cannot start a child and forward signals as that of hydra does: a worker accepts its task only when its parent is the run that holds the lease (`parentLock` in `run-handshake.ts`), so the process has to become the native program.
