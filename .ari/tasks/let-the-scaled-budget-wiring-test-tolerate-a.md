---
title: "Let the scaled-budget wiring test tolerate a busy round"
pack: "autonomous"
scope: ["tools/builder/index.test.ts"]
lock:
  - tools/builder/index.ts
  - tools/builder/startup-probe.ts
  - tools/builder/startup-reference.js
depends: []
criteria:
  - id: "AC-1"
    text: "The builder test 'holds the CLI to the package's budget scaled by the host's own Bun startup, at most twice' delays every Bun start by a named 250 ms through the working-directory bunfig preload and gives the package a 250 ms budget, so the CLI is always over the package's budget and passes only within the capped 500 ms; it asserts that the build passes, that the log names 'budget 500.0 ms', and that the builder made fewer CLI runs than all 5 rounds (35), instead of exactly one round, so a busy round on a loaded runner no longer fails it while deciding on another round against the unscaled budget still does"
    checks: [builder, delay]
  - id: "AC-2"
    text: "The builder's production code, the probe and the reference program are unchanged, and the other builder tests keep their assertions"
    checks: [builder]
checks:
  builder:
    run: bun test tools/builder --timeout 60000
    expect: pass
    timeout: 900
  delay:
    run: grep -q "const HOST_DELAY_MS = 250;" tools/builder/index.test.ts && grep -q 'budget 500.0 ms' tools/builder/index.test.ts && grep -q "toBeLessThan(ALL_ROUNDS_RUNS)" tools/builder/index.test.ts
    expect: pass
    timeout: 30
invariants:
  - bun check
  - bun biome check tools
  - bun run lint:size
budget:
  attempts: 3
---
The wiring test added by `cap-the-host-scale-of-the-startup-budget` failed in #220's macOS `Test` job (run 51456161486), which runs every test file in parallel worker processes. With every Bun start delayed by 100 ms, Bun alone measured at best 122.1 ms, but the fixture CLI stayed over the 200 ms capped budget for three rounds and passed only in the fourth, at 194.2 ms, so the build passed and the assertion of exactly one round of 7 runs failed. The margin between the CLI (the delay plus its own startup) and the capped budget (twice the delay) was the delay itself, 100 ms, which a loaded runner used up.

This task raises the delay and the package budget to 250 ms, so the capped budget is 500 ms and the CLI has 250 ms of margin, and asserts fewer than 35 runs rather than exactly 7: the build still fails if the builder judges the unscaled budget, and still measures every round if it decides on another round against the unscaled budget. A reviewer can verify it with `bun test tools/builder --timeout 60000`.
