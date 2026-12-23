---
title: "Cap the host scale of the startup budget and pin its wiring"
pack: "autonomous"
scope: ["tools/builder/**", "tools/AGENTS.md", "tools/README.md"]
lock:
  - packages/ariadne/build.ts
  - packages/sisyphus/build.ts
  - packages/hydra/build.ts
  - packages/atlas/build.ts
  - packages/argus/build.ts
depends: []
criteria:
  - id: "AC-1"
    text: "startupTimeBudgetMs scales maxStartupMs by the host's Bun startup against REFERENCE_BUN_STARTUP_MS (still 10 ms), never below 1 and never above a named MAX_HOST_SCALE of 2, so a slow, contended or slower-Bun host gets at most twice the package's budget; tests on literal values keep 60 ms at a 10 ms and a 6 ms host, give 96 ms at 16 ms, and give 120 ms at 30 ms and at 300 ms; the budgets in every build.ts stay as they are"
    checks: [builder, cap, budgets]
  - id: "AC-2"
    text: "A builder-level regression test pins the scaled budget's wiring: with a bunfig.toml preload in the build's working directory that delays every Bun start by 100 ms and a 100 ms package budget, a CLI that is always over 100 ms but within the capped 200 ms passes after exactly one round of 7 runs, and the build log names the applied 200.0 ms budget, so judging the fastest run or deciding on another round against the unscaled budget fails the test"
    checks: [builder]
  - id: "AC-3"
    text: "A failing reference run no longer throws inside the probe: the probe reports it like a failing --version run, naming the command that failed, and the build fails with the reference program's own exit code and stderr rather than the probe's exit code and a stack trace; a regression test makes only the reference exit 3 through a preload and asserts the message"
    checks: [builder]
  - id: "AC-4"
    text: "The reference program is tools/builder/startup-reference.js, plain JavaScript, so its timing pays no TypeScript transpile or tsconfig lookup that a bundled CLI does not pay; the .ts reference is removed"
    checks: [reference, builder]
  - id: "AC-5"
    text: "tools/AGENTS.md states the cap, its value and why it exists (contention noise and a slower Bun release would otherwise widen the budget without bound), and that the reference is plain JavaScript; tools/README.md says the time budget is lengthened at most twice; the earlier guide and README checks and the repository guide tests still pass"
    checks: [guide, readme, guides]
checks:
  builder:
    run: bun test tools/builder --timeout 60000
    expect: pass
    timeout: 900
  cap:
    run: grep -q "const MAX_HOST_SCALE = 2;" tools/builder/index.ts && grep -q "export const REFERENCE_BUN_STARTUP_MS = 10;" tools/builder/index.ts
    expect: pass
    timeout: 30
  budgets:
    run: grep -q "const MAX_STARTUP_MS = 60;" packages/ariadne/build.ts && grep -q "const MAX_STARTUP_MS = 60;" packages/atlas/build.ts && grep -q "const MAX_STARTUP_MS = 80;" packages/hydra/build.ts && grep -q "const MAX_STARTUP_MS = 100;" packages/sisyphus/build.ts && grep -q "const MAX_STARTUP_MS = 100;" packages/argus/build.ts
    expect: pass
    timeout: 30
  reference:
    run: test -f tools/builder/startup-reference.js && test ! -e tools/builder/startup-reference.ts && grep -q "startup-reference.js" tools/builder/startup-probe.ts
    expect: pass
    timeout: 30
  guide:
    run: grep -q "MAX_HOST_SCALE" tools/AGENTS.md && grep -q "startup-reference.js" tools/AGENTS.md && grep -q "median" tools/AGENTS.md && grep -q "reference Bun startup" tools/AGENTS.md && grep -q "probe" tools/AGENTS.md && grep -q "shared libraries and page cache" tools/AGENTS.md
    expect: pass
    timeout: 30
  readme:
    run: "grep -q 'at most twice' tools/README.md && ! grep -q 'five times' tools/README.md && grep -q '7 times' tools/README.md && grep -q 'Bun alone' tools/README.md && grep -q 'AGENTS.md' tools/README.md && grep -q '^## Trust model' tools/README.md"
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
Review of #220 found that the host scale of the startup budget, `max(1, referenceMs / 10)`, has no upper limit: it multiplies the whole budget, contention noise included, so a slow or contended job, or a Bun release that starts slower, widens the budget without bound and a real regression passes on exactly the jobs that used to fail at random. No builder-level test pinned how the scaled budget is wired into `bunPackageBuilder`, a failing reference run threw inside the probe so the build reported the probe's exit code and a stack trace, and the reference was a `.ts` file whose timing includes a transpile that a bundled CLI does not pay.

This task caps the scale at 2, so ariadne's 60 ms budget is at most 120 ms on any host (#220's slowest CI job measured ariadne at 85.1 ms with Bun alone at 19.7 ms), pins the wiring with a test that slows every Bun start through a working-directory bunfig preload, reports a failing reference run with its own exit code and stderr, and makes the reference plain JavaScript. A reviewer can verify it with `bun test tools/builder --timeout 60000` and by reading the applied budget in CI's macOS build logs.
