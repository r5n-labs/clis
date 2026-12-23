---
title: "Give the builder a Linux startup memory budget"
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
    text: "On Linux the builder holds a CLI's peak RSS to the package's MAX_RSS_MB plus a fixed allowance for the shared libraries and page cache that Linux counts in ru_maxrss, named for that reason, so ariadne's 48 MB budget becomes 60 MB on Linux; on every other platform the package's budget applies unchanged, so ariadne stays at 48 MB on macOS; a regression test shows the 60 MB budget on linux and the 48 MB one on darwin, and the failure message names the budget that was applied"
    checks: [builder, allowance]
  - id: "AC-2"
    text: "The builder keeps its other behaviour: the startup time budget, the best of several rounds, the probe process and a failing --version run; the builder tests pass on macOS and Linux, and no package's build.ts changes"
    checks: [builder, budgets]
  - id: "AC-3"
    text: "tools/AGENTS.md says that the builder adds a Linux allowance to the memory budget, how much, and why, and the repository guide tests still pass"
    checks: [guide, guides]
checks:
  builder:
    run: bun test tools/builder --timeout 60000
    expect: pass
    timeout: 900
  allowance:
    run: grep -q "const LINUX_SHARED_LIBRARY_AND_PAGE_CACHE_RSS_MB = 12;" tools/builder/index.ts
    expect: pass
    timeout: 30
  budgets:
    run: grep -q "const MAX_RSS_MB = 48;" packages/ariadne/build.ts && grep -q "const MAX_STARTUP_MS = 60;" packages/ariadne/build.ts
    expect: pass
    timeout: 30
  guide:
    run: grep -q "shared libraries and page cache" tools/AGENTS.md
    expect: pass
    timeout: 30
  guides:
    run: bun test tools/scripts/repository-guide.test.ts --timeout 30000
    expect: pass
    timeout: 300
invariants:
  - bun check
  - bun biome check tools
  - bun run lint:size
budget:
  attempts: 3
---
With the startup probe measuring the CLI's own memory, CI's Linux `Ariadne Verify` job measures ariadne at 51.8 MB peak RSS against its 48 MB budget, so the `build` check of `raise-the-ariadne-bundle-size-budget-for-the` fails there. The same bundle uses 31 to 34 MB on macOS, and on Linux arm64 ariadne 0.13.0 measures the same as this branch, so this is how Linux counts memory, not a regression: Linux's `ru_maxrss` counts the shared libraries and page cache that the process maps, which macOS reports differently.

This task adds a fixed Linux allowance of 12 MB to every package's memory budget in `tools/builder`, so ariadne's 48 MB budget becomes 60 MB on Linux and stays 48 MB elsewhere. The packages' `build.ts` files and their `MAX_RSS_MB` constants do not change. An allowance, rather than a flat 60 MB budget, keeps a deliberately impossible budget failing on Linux (the builder tests that run in `Linux Tests`) and keeps argus's 64 MB budget from being lowered there. A reviewer can verify it with `bun test tools/builder --timeout 60000` on macOS and Linux, for example in `oven/bun:1.4.5`.
