---
title: "Measure CLI startup only after every package has built"
pack: "autonomous"
priority: "high"
scope:
  - tools/builder/index.ts
  - tools/builder/startup-queue.ts
  - tools/builder/build-all.ts
  - tools/builder/build-all.test.ts
  - package.json
  - tools/AGENTS.md
  - AGENTS.md
lock:
  - tools/builder/index.test.ts
depends: []
criteria:
  - id: "AC-1"
    text: "`bun run build` runs `tools/builder/build-all.ts`, which builds every package with `bun --filter '*' build` and defers each builder's startup check: the builder of a CLI with a startup budget writes a request (package name, directory, entry, budgets) into the directory named by `R5N_DEFERRED_STARTUP_DIR` instead of timing it, and `build-all.ts` times the queued CLIs only after the whole build command has exited, one CLI at a time, in package-name order. A test pins it with fixture CLIs whose `--version` fails unless the build command has finished"
    checks: [build-all]
  - id: "AC-2"
    text: "A package built on its own (`bun --filter <name> build`, or `bun build.ts` in the package) still times its startup right after its own build, with the same samples, rounds, host scaling, budgets, log line and failure messages as before; the locked builder suite passes unchanged"
    checks: [build-all, builder]
  - id: "AC-3"
    text: "When the build command fails, `bun run build` times nothing and exits with the build command's exit code; when one or more queued CLIs miss a budget, it times every queued CLI, prints each failure with its package name and exits 1; the queue directory is removed in every case"
    checks: [build-all]
  - id: "AC-4"
    text: "The tools guide says that `bun run build` times every CLI after all packages have built and why (a parallel build shares the runner with the timing), and how a single-package build differs; the root guide's quick reference still names `bun run build` and `bun --filter <name> build`"
    checks: [build-all]
checks:
  build-all:
    run: bun test tools/builder/build-all.test.ts --timeout 120000
    expect: pass
    timeout: 900
  builder:
    run: bun test tools/builder/index.test.ts --timeout 120000
    expect: pass
    timeout: 900
invariants:
  - bun check
  - bun biome check
  - bun run lint:size
budget:
  attempts: 4
---
`bun run build` runs `bun --filter '*' build`, which builds the five CLIs at once, and each builder times its CLI's `--version` as soon as its own bundle is written. On a three-core macOS runner the timing of the last packages, ariadne above all, then shares the machine with other packages' type checks and bundling: in the Build job of CI run 51523459262 atlas, hydra and sisyphus measured 33 to 36 ms and ariadne 55.5 ms within the same second, against 41 ms for ariadne in a quieter job. This noise makes ariadne's 60 ms budget fail at random.

This task makes the repository build queue the startup checks and run them after every package has built, one CLI at a time, while a package built on its own keeps timing itself at once. The budgets, the host scaling and the probe stay as they are.

A reviewer verifies it with `tools/builder/build-all.test.ts`, whose fixture CLIs fail their `--version` unless the build command has exited, so a check that ran during the build fails, and with the locked builder suite, which must pass unchanged.
