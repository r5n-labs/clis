---
title: "Measure CLI startup memory from a fresh probe process on Linux"
pack: "autonomous"
scope:
  - tools/builder/**
  - tools/AGENTS.md
lock:
  - packages/ariadne/build.ts
  - packages/sisyphus/build.ts
  - packages/hydra/build.ts
  - packages/atlas/build.ts
  - packages/argus/build.ts
depends: []
criteria:
  - id: "AC-1"
    text: "The builder measures a CLI's --version startup time and peak RSS in a fresh probe process that the builder starts, so on Linux, where a child's ru_maxrss counts the peak memory of the process that spawned it, the peak RSS is the CLI's own and no longer the builder's; a test that holds 256 MB in the test process and builds a CLI with a 128 MB memory budget passes on Linux and macOS"
    checks: [builder]
  - id: "AC-2"
    text: "The builder keeps its behaviour: the startup and memory budgets, the best of several rounds on a busy machine, and a failing --version run that fails the build with its exit code and stderr; the existing builder tests pass unchanged"
    checks: [builder]
  - id: "AC-3"
    text: "tools/AGENTS.md says that the builder measures startup in a probe process, and why"
    checks: [guide]
checks:
  builder:
    run: bun test tools/builder --timeout 60000
    expect: pass
    timeout: 900
  guide:
    run: grep -q "probe" tools/AGENTS.md
    expect: pass
    timeout: 30
invariants:
  - bun check
  - bun biome check tools
  - bun run lint:size
budget:
  attempts: 4
---
On Linux, `ru_maxrss` of a child that Bun spawns includes the peak memory of the spawning process, because the child shares its parent's address space until it execs. The builder spawns `<cli> --version` itself after it has type-checked and bundled, so in CI's Linux `Ariadne Verify` job `bun --filter @r5n/ariadne build` reported 93.6 MB peak RSS and failed the 48 MB budget, while the same bundle uses about 47 MB when a small process starts it. macOS does not inherit the figure, which is why the macOS `Build` job and local builds never saw it.

This task makes the builder start a small probe script, which runs the CLI the same number of times and reports each run's time and peak RSS as JSON, so the measured memory belongs to the CLI on every platform. The budgets themselves do not change. A reviewer can verify it with the builder tests, and on Linux, for example in `oven/bun:1.4.5`, by building a package from a process that holds a large buffer.
