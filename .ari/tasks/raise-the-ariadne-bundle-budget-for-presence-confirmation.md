---
title: "Raise the ariadne bundle budget for presence confirmation"
pack: "basic"
scope: ["packages/ariadne/build.ts"]
lock: []
depends: []
criteria:
  - id: "AC-1"
    text: "packages/ariadne/build.ts sets MAX_SIZE_KB to 900 and keeps MAX_STARTUP_MS at 75 and MAX_RSS_MB at 48"
    checks: [budget]
  - id: "AC-2"
    text: "The ariadne release build passes its size, startup and RSS budgets"
    checks: [build]
checks:
  budget:
    run: grep -q '^const MAX_SIZE_KB = 900;$' packages/ariadne/build.ts && grep -q '^const MAX_STARTUP_MS = 75;$' packages/ariadne/build.ts && grep -q '^const MAX_RSS_MB = 48;$' packages/ariadne/build.ts
    expect: pass
    timeout: 30
  build:
    run: bun --filter @r5n/ariadne build
    expect: pass
    timeout: 600
invariants:
  - bun check
  - bun biome check packages/ariadne
budget:
  attempts: 3
---
Confirming a decision with a security key or Touch ID, reading SSH signatures and keying config trust by repository add about 18 KB of code that runs, which brings the ariadne bundle to 887.5 KB, over the 880 KB budget. A module by module comparison with develop shows no dependency and no dead code among the additions.

Raise the size budget to 900 KB and leave the startup and RSS budgets as they are: `ari --version` starts in 51.6 ms with 36.2 MB on the machine that measured it.

Verify with `bun --filter @r5n/ariadne build`, which prints the bundle size, the startup time and the memory against the budgets.
