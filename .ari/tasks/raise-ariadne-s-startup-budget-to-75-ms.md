---
title: "Raise ariadne's startup budget to 75 ms"
pack: "autonomous"
priority: "high"
scope:
  - packages/ariadne/build.ts
  - tools/builder/index.test.ts
  - tools/builder/package-budgets.test.ts
  - tools/AGENTS.md
lock:
  - tools/builder/build-all.test.ts
depends: []
criteria:
  - id: "AC-1"
    text: "`packages/ariadne/build.ts` passes `maxStartupMs` 75 to the builder; its size budget (880 KB) and memory budget (48 MB) and every other package's budgets stay as they are. `tools/builder/package-budgets.test.ts` reads the budget constants of every package's `build.ts` and pins ariadne at 75 ms and the other four at their current values"
    checks: [budgets]
  - id: "AC-2"
    text: "The tools guide's worked examples of the host scaling name ariadne's new budget, and they equal what `startupTimeBudgetMs` computes from the constant in `packages/ariadne/build.ts`: 120 ms on a host where Bun alone takes 16 ms and at most 150 ms on any host; `package-budgets.test.ts` checks the guide against that computation, and the builder suite's ariadne examples use 75 ms"
    checks: [budgets, builder]
  - id: "AC-3"
    text: "The host scaling, the cap, the probe and the deferred timing are unchanged: the builder suite and the locked `build-all.test.ts` pass"
    checks: [builder, build-all]
checks:
  budgets:
    run: bun test tools/builder/package-budgets.test.ts --timeout 60000
    expect: pass
    timeout: 300
  builder:
    run: bun test tools/builder/index.test.ts --timeout 120000
    expect: pass
    timeout: 900
  build-all:
    run: bun test tools/builder/build-all.test.ts --timeout 120000
    expect: pass
    timeout: 900
invariants:
  - bun check
  - bun biome check
  - bun run lint:size
budget:
  attempts: 4
---
ariadne's `--version` measures 49.5 to 55.5 ms on CI's macOS runners against a 60 ms budget, and profiling shows that the cost is inherent to a single-file bundle of its size: about half of it is parsing code that `--version` never runs, and lazy imports inside one file recover only about 6 %. The owner decided that ari stays one executable file and moves to Blood later, and asked for the budget to rise to 75 ms with the numbers in the design.

This task raises `MAX_STARTUP_MS` in `packages/ariadne/build.ts` from 60 to 75 and updates the tools guide's worked examples and the builder suite's ariadne examples to match. The host scaling, its cap and every other budget stay as they are.

A reviewer verifies it with `tools/builder/package-budgets.test.ts`, which reads every package's budget constants and checks the guide's examples against `startupTimeBudgetMs`, and with the builder suites.
