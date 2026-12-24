---
title: "Adopt the Biome, TypeScript and Bun types bump"
pack: "autonomous"
scope:
  - bun.lock
  - package.json
  - tools/builder/**
  - packages/ariadne/tests/helpers/cli.ts
  - packages/ariadne/tests/memory/helpers.ts
  - packages/ariadne/tests/services/active-pointer.test.ts
  - packages/ariadne/tests/cli/run-worktree-submodules.test.ts
  - packages/core/tests/helpers/demo.ts
  - packages/ariadne/src/commands/memory/memory-modes.ts
  - packages/ariadne/src/domain/scope-overlap.ts
  - packages/ariadne/src/services/decisions/backing.ts
  - packages/ariadne/src/services/run-queue/recovery.ts
  - packages/hydra/src/providers/runner-process.ts
  - packages/sisyphus/src/services/repository-state.ts
lock:
  - packages/ariadne/build.ts
  - packages/sisyphus/build.ts
  - packages/hydra/build.ts
  - packages/atlas/build.ts
  - packages/argus/build.ts
depends: []
criteria:
  - id: "AC-1"
    text: "With TypeScript 7.1.2 and @types/bun 1.5.0, where a Bun.spawnSync exit code is number | null, every workspace type-checks; the startup probe in tools/builder reports a --version run that a signal ended as 'was ended by <signal>' instead of 'exited with null', the builder fails such a build with that message, and a builder regression test pins it; a run that exits with a code still fails with 'exited with <code>'"
    checks: [types, builder, signalled]
  - id: "AC-2"
    text: "The test helpers of ariadne and cli-core that read a Bun.spawnSync exit code keep returning a number and throw an error that names the signal when a signal ended the child, and the tests that use them pass"
    checks: [types, helpers]
  - id: "AC-3"
    text: "Biome 2.6.11 accepts the repository: the files it reformats change only in formatting, and no lint rule is disabled or relaxed"
    checks: [lint]
  - id: "AC-4"
    text: "bun.lock matches package.json's catalog after the bump, every CLI builds within its unchanged size and startup budgets, and no package's build.ts changes"
    checks: [lockfile, build]
checks:
  types:
    run: bun check
    expect: pass
    timeout: 600
  builder:
    run: bun test tools/builder --timeout 60000
    expect: pass
    timeout: 900
  signalled:
    run: grep -q "was ended by" tools/builder/startup-probe.ts && grep -q "was ended by SIG" tools/builder/index.test.ts
    expect: pass
    timeout: 30
  helpers:
    run: bun test packages/core/tests packages/ariadne/tests/memory packages/ariadne/tests/services/active-pointer.test.ts packages/ariadne/tests/cli/run-worktree-submodules.test.ts --timeout 60000
    expect: pass
    timeout: 1500
  lint:
    run: bun biome check
    expect: pass
    timeout: 300
  lockfile:
    run: bun install --frozen-lockfile
    expect: pass
    timeout: 300
  build:
    run: bun run build
    expect: pass
    timeout: 900
invariants:
  - bun check
  - bun biome check
  - bun run lint:size
budget:
  attempts: 3
---
Dependabot's PR #206 bumps @biomejs/biome 2.6.10 to 2.6.11, @types/bun 1.4.5 to 1.5.0, typescript 7.0.2 to 7.1.2 and four smaller packages, and its Lint, Type Check and Build jobs fail.

Biome 2.6.11 prints a short union type on one line where 2.6.10 kept a leading `|` per member, so six source files only need reformatting. @types/bun 1.5.0 types `SyncSubprocess.exitCode` as `number | null`, `null` when a signal ended the process, so the startup probe (`tools/builder/startup-probe.ts`) and four test helpers stop type-checking, and the builder cannot build any CLI. The probe now describes a signal-ended run instead of reporting a null code, and the helpers throw when a signal ends the child, so their callers keep a numeric exit code.

A reviewer can verify it with `bun check`, `bun biome check`, `bun run build` and `bun test tools/builder --timeout 60000`.
