---
title: "Judge CLI startup against the host's own Bun startup"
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
    text: "The startup probe runs each CLI --version 7 times per round and, before each run, times a reference program that only starts Bun and prints a version; the builder judges the fastest CLI run against the package's maxStartupMs scaled by the host's speed, the fastest reference run divided by a named reference Bun startup time and never below 1, so a host where Bun itself starts slower than on the reference runner gets a proportionally longer budget and a faster host never a shorter one; the budgets' values in every build.ts stay as they are, and the build log and the failure message name the reference startup and the budget that was applied"
    checks: [builder, samples, budgets]
  - id: "AC-2"
    text: "Regression tests in tools/builder/index.test.ts: a CLI whose first run is slow passes within the first round of 7 runs, so the slow run neither fails the build nor starts another round; a CLI that is slow on every run still fails its startup budget; and the exported budget function scales a 60 ms budget on literal values, up for a slow host and never down for a fast one"
    checks: [builder]
  - id: "AC-3"
    text: "The builder keeps its other behaviour: peak RSS is still measured from the fresh probe process and held to the package's maxRssMb plus the Linux allowance, more rounds still follow on a busy machine, and a failing --version run or a failing probe still fails the build with its exit code and stderr; the builder tests pass on macOS and Linux"
    checks: [builder, allowance]
  - id: "AC-4"
    text: "tools/AGENTS.md says why the builder judges the fastest run rather than the median, why it scales the time budget by the reference Bun startup and by how much, and the repository guide tests still pass"
    checks: [guide, guides]
checks:
  builder:
    run: bun test tools/builder --timeout 60000
    expect: pass
    timeout: 900
  samples:
    run: grep -q "const STARTUP_SAMPLES = 7;" tools/builder/index.ts
    expect: pass
    timeout: 30
  budgets:
    run: grep -q "const MAX_STARTUP_MS = 60;" packages/ariadne/build.ts && grep -q "const MAX_STARTUP_MS = 60;" packages/atlas/build.ts && grep -q "const MAX_STARTUP_MS = 80;" packages/hydra/build.ts && grep -q "const MAX_STARTUP_MS = 100;" packages/sisyphus/build.ts && grep -q "const MAX_STARTUP_MS = 100;" packages/argus/build.ts
    expect: pass
    timeout: 30
  allowance:
    run: grep -q "const LINUX_SHARED_LIBRARY_AND_PAGE_CACHE_RSS_MB = 12;" tools/builder/index.ts
    expect: pass
    timeout: 30
  guide:
    run: grep -q "median" tools/AGENTS.md && grep -q "reference Bun startup" tools/AGENTS.md && grep -q "probe" tools/AGENTS.md && grep -q "shared libraries and page cache" tools/AGENTS.md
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
  attempts: 4
---
The macOS `Build` and `Integration Tests` jobs fail at random on ariadne's 60 ms startup budget, and a rerun passes. The builder already judges the fastest of 5 runs and measures up to 5 rounds a second apart, so a slow first run is not the cause: on 2026-12-23 run 51430701486 measured ariadne at best 64.0 ms over 25 runs, after every other build had finished, and run 51425490094 at 75.8 ms, while passing runs measure 40 to 58 ms. In the slow runs atlas, hydra and sisyphus are slower in the same proportion, so the whole runner is slower for the job, and no statistic over a few seconds of samples from that host can recover the fast host's figure.

This task makes the probe time a reference program, which only starts Bun, before each CLI run, and the builder scales a package's time budget by how much slower than a named reference the host starts Bun. A runner that is uniformly 1.6 times slower then allows ariadne 96 ms, while a CLI that regresses relative to Bun itself still fails on any host. The budgets in the packages' `build.ts` files, the memory measurement from the fresh probe (#215) and the Linux memory allowance stay as they are. A reviewer can verify it with `bun test tools/builder --timeout 60000` and by reading the reference and applied budget in the build log of CI's macOS jobs.
