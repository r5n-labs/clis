---
title: "Raise the ariadne bundle size budget for the user-scope install"
pack: "autonomous"
scope:
  - packages/ariadne/build.ts
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "packages/ariadne/build.ts sets MAX_SIZE_KB to 880, the smallest round value of ten above the bundle of this branch (857.56 KB) with about 20 KB of headroom, and the ariadne build, which enforces the budget, succeeds"
    checks: [build]
  - id: "AC-2"
    text: "The startup time and memory budgets (MAX_STARTUP_MS and MAX_RSS_MB) are unchanged"
    checks: [budgets]
checks:
  build:
    run: bun --filter @r5n/ariadne build
    expect: pass
    timeout: 600
  budgets:
    run: grep -q "const MAX_STARTUP_MS = 60;" packages/ariadne/build.ts && grep -q "const MAX_RSS_MB = 48;" packages/ariadne/build.ts && grep -q "const MAX_SIZE_KB = 880;" packages/ariadne/build.ts
    expect: pass
    timeout: 30
invariants:
  - bun check
  - bun biome check packages/ariadne
budget:
  attempts: 3
---
After develop's #205 raised the ariadne size budget to 820 KB, the user-scope install, the update check and the setup check on this branch bring the bundle to 857.56 KB, so `bun run build` fails on the size budget. This task raises the budget to 880 KB, the smallest round value that fits with about 20 KB of headroom, and leaves the startup and memory budgets alone. A reviewer can verify it by running `bun --filter @r5n/ariadne build`.
