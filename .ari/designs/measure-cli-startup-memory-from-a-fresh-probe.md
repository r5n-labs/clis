# Measure CLI startup memory from a fresh probe process on Linux

## Problem

`tools/builder` enforces each CLI's startup budgets by spawning `<cli> --version` from the build process and reading the child's `resourceUsage.maxRSS`. On Linux this figure is wrong. Bun starts children with a vfork-style clone, so the child shares its parent's address space until it execs, and the kernel carries that address space's high-water mark into the child's `ru_maxrss`. The builder has just type-checked and bundled, so its peak memory becomes the CLI's.

CI's Linux `Ariadne Verify` job re-runs `bun --filter @r5n/ariadne build` and reported 93.6 MB peak RSS against the 48 MB budget. In `oven/bun:1.4.5` (Linux arm64), `bun -e 0` measures 22 MB from a small parent and 173 MB from a parent that holds 150 MB. The ariadne bundle measures about 47 MB from a small parent, on this branch and in the published 0.13.0 alike. macOS inherits nothing, so the macOS `Build` job and local builds never showed the problem.

## Context

- `tools/builder/index.ts` `sampleStartup` takes five `Bun.spawnSync` samples. `measureStartup` takes the best of up to five rounds while the time is over budget, and `enforceStartupBudgets` fails the build with `exceeds startup budget: ...` and names the startup time and the peak RSS.
- `tools/builder/index.test.ts` pins the budgets, the busy-machine retry (through a file in the CLI's working directory), and a failing `--version` that surfaces its exit code and stderr.
- The CLI packages call `bunPackageBuilder` with `maxStartupMs` and `maxRssMb` from their `build.ts`. The task locks those files, so the budgets do not change.
- Knowledge consulted:
  - to-pin-which-commands-ari-verify: tests pin structural facts rather than wall-clock budgets. The new test pins memory attribution, a fact, using a generous budget.

## Options

1. **A probe process.** The builder starts `bun tools/builder/startup-probe.ts <main> <samples>`, a small script that times and runs the CLI `samples` times and prints the samples, or the first failure, as JSON. The CLI's parent is then a fresh process of about 20 MB, below every CLI's own figure, so the CLI's peak RSS is its own on every platform. The cost is one extra Bun start per round, plus parsing the probe's JSON.
2. **Run a probe only on Linux.** Same mechanism, but two code paths, one of which macOS CI never exercises.
3. **Use GNU `time -f %M`.** It depends on a binary that is not on every runner or developer machine.
4. **Skip the memory budget on Linux.** This weakens a check instead of fixing it.

## Decision

Option 1, on every platform, so that the macOS `Build` job also exercises the Linux code path. The probe takes the samples, so the time is measured from a small process too, which is at least as fair as measuring from the builder. The probe reports failures as data, and the builder keeps its error messages, so the build still fails with `--version exited with <code>` and the stderr. The builder validates the probe's output with banditypes, the repository's runtime validator, which `@r5n/tools` already depends on.

## Acceptance criteria

- AC-1: The probe measures the CLI's own peak RSS. A test that holds 256 MB in the test process builds a CLI with a 128 MB memory budget and passes on Linux and macOS.
- AC-2: The budgets, the busy-machine rounds and the failing `--version` message behave as before, and the existing builder tests pass unchanged.
- AC-3: `tools/AGENTS.md` names the probe and says why it exists.

## Scope

- Changed: `tools/builder/index.ts`, the new `tools/builder/startup-probe.ts`, `tools/builder/index.test.ts` and `tools/AGENTS.md`.
- Left alone: every package's `build.ts` (locked), the budgets, the CI workflows and the size check.

## Risks and open questions

- The real Linux x64 RSS of the ariadne bundle is close to its 48 MB budget: about 47 MB on Linux arm64, for develop's 0.13.0 too. If CI's x64 runner measures above 48 MB once the figure is correct, that is a separate budget decision for the owner, and this task does not change any budget.
- The probe's own memory sets a floor of about 20 MB on Linux, which is below every CLI's figure and far below every budget.
