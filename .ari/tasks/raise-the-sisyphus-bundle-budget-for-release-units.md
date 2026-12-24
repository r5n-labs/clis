---
title: "Raise the sisyphus bundle budget for release units"
pack: "autonomous"
scope: ["packages/sisyphus/build.ts"]
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "packages/sisyphus/build.ts sets MAX_CLI_SIZE_KB to 335 and keeps MAX_STARTUP_MS at 100 and MAX_RSS_MB at 52"
    checks: [budget]
  - id: "AC-2"
    text: "The sisyphus release build passes its size, startup and RSS budgets"
    checks: [build]
checks:
  budget:
    run: grep -q '^const MAX_CLI_SIZE_KB = 335;$' packages/sisyphus/build.ts && grep -q '^const MAX_STARTUP_MS = 100;$' packages/sisyphus/build.ts && grep -q '^const MAX_RSS_MB = 52;$' packages/sisyphus/build.ts
    expect: pass
    timeout: 30
  build:
    run: bun --filter @r5n/sisyphus build
    expect: pass
    timeout: 600
invariants:
  - bun check
  - bun biome check
budget:
  attempts: 3
---
The release-unit work in PR #213 brings the sisyphus bundle to about 319 KB, over the 315 KB budget that #205 set. Raise the size budget to 335 KB so that work fits with headroom, and leave the startup and RSS budgets as they are.

Verify with `bun --filter @r5n/sisyphus build`, which prints the bundle size against the budget.
