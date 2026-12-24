# Measure CLI startup only after every package has built

## Problem

`bun run build` is `bun --filter '*' build`, which runs the five package builds at the same time. Each `build.ts` calls `bunPackageBuilder` (`tools/builder/index.ts`), which type-checks, bundles and then, for a CLI with a startup budget, times `<cli> --version` through `startup-probe.ts` straight away. The packages that finish last are timed while the others still type-check and bundle on the same runner. In the Build job of CI run 51523459262 (macOS, three cores) atlas, hydra and sisyphus were timed at 33.7, 35.9 and 33.1 ms within the same 0.5 s, and ariadne, about a second later, at 55.5 ms against its 60 ms budget, with Bun alone at 9.7 ms; the Integration Tests job of run 51498854970, which builds again on another runner, timed ariadne at 41.2 ms. The best-of-7 rule cannot remove that noise when a whole round shares the machine with another build, so ariadne fails the Build job at random. The other required jobs that call `bun run build` (Integration Tests, and the Release job of `release.yml`) see the same contention.

## Context

- `tools/builder/index.ts` holds the probe, the best-of-rounds loop (`measureStartup`, 7 samples a round, up to 5 rounds a second apart while over budget), the host scaling (`startupTimeBudgetMs`) and the Linux RSS allowance (`startupRssBudgetMb`); `enforceStartupBudgets` prints the `⏱️` line and throws `❌ <package> exceeds startup budget: ...`. None of that changes.
- Every package's `build.ts` passes its own `maxStartupMs` and `maxRssMb` constants to `bunPackageBuilder`, so only the builder knows a package's budgets and entry; any later step has to get them from the builder.
- The root guide's quick reference documents `bun run build` and `bun --filter <name> build`; `.github/workflows/ci.yml` (Build, Integration Tests) and `release.yml` call `bun run build`, and `.sisyphus/config.json` declares it as the release build, so changing the root script changes all of them at once with no workflow edit.
- `.github/AGENTS.md`: no contract may run a build, because Ariadne Verify runs on Linux, where the builder's memory budget counts the build process; this task's checks are tests on fixture packages.
- Knowledge consulted: to-pin-which-commands-ari-verify (pin behaviour with structural counters, never a wall-clock budget); no-source-or-test-file-may (the 1000-line limit).
- The owner's answer to the earlier task start-ari-without-loading-every-command-s-code: ari stays one executable file, and this measurement fix comes first as its own task.

## Options

- **A. Build the packages one after another** (`bun --filter '*' --sequential build`). Simple, but each package is still timed right after its own build while the next build may already be starting its type check, it slows the Build job by roughly the sum of five type checks, and it does not do what the owner asked: time after every package has built.
- **B. A queue of deferred startup checks (chosen).** The root `build` script becomes `bun tools/builder/build-all.ts`. It creates a temporary queue directory, runs `bun --filter '*' build` with `R5N_DEFERRED_STARTUP_DIR` set to it, and the builder, seeing the variable, writes `<queue>/<package>.json` with the package name, its directory, the absolute entry and the budgets, prints that the check waits for the other builds, and returns. When the build command has exited with 0, `build-all.ts` reads the queue in package-name order and runs the existing `enforceStartupBudgets` for each, one at a time, with the probe started in the package's directory, collects every failure, prints them and exits 1 if there was one. A failed build exits with its own code and times nothing. The queue directory is removed in a `finally`. A package built without the variable times itself at once, as today.
- **C. Let every builder wait for the others** (a lock or a barrier file per package). It keeps one process per package but needs to know how many packages build, and a crashed build would leave the others waiting; B gets the same effect with one orchestrator and no waiting.

## Decision

Option B: it measures exactly when the owner asked for, after every package has built, leaves no process waiting on another, keeps single-package builds and every budget, rule and message unchanged, and needs no workflow edit because every caller already runs `bun run build`. The queue lives in a fresh temporary directory, never in `dist/`, so nothing extra reaches a published package. The variable is the only switch, so a nested build that inherits it defers too, which is what the root build wants; `build-all.ts` reads it only from its own child.

## Acceptance criteria

- AC-1: `bun run build` runs `tools/builder/build-all.ts`, which runs `bun --filter '*' build` with `R5N_DEFERRED_STARTUP_DIR` set; the builder queues its startup check instead of timing it, and `build-all.ts` times the queued CLIs after the build command has exited, one at a time in package-name order. Fixture CLIs whose `--version` fails unless the build command has finished pin it: one test runs the real `bun --filter '*' build` over a fixture workspace in which one CLI builds two seconds after the other and the first CLI's `--version` fails while the second's bundle is missing; another runs a build command that writes a marker only as its last act.
- AC-2: a package built on its own times its startup right after its build, unchanged; the locked `tools/builder/index.test.ts` passes unchanged, and a fixture built without the variable fails on the same CLI that passes under `build-all.ts`.
- AC-3: a failed build times nothing and passes on its exit code; budget failures of several CLIs are all reported and exit 1; the queue directory is gone afterwards.
- AC-4: `tools/AGENTS.md` describes the queue, the variable and why, and the single-package difference; the root quick reference keeps both build commands.

## Scope

- `tools/builder/startup-queue.ts` (new): the variable's name, writing and reading a request, validated with banditypes.
- `tools/builder/index.ts`: queue instead of timing when the variable is set; `enforceStartupBudgets` exported and given the directory to start the probe in.
- `tools/builder/build-all.ts` (new) and `tools/builder/build-all.test.ts` (new).
- `package.json`: the `build` script.
- `tools/AGENTS.md` and, if a line needs it, `AGENTS.md`.
- Left alone: every package's `build.ts` and budgets, the probe, the workflows, and the locked builder suite.

## Risks and open questions

- `bun --filter` passes the environment to every package script; if a future Bun dropped it, the builders would time at once again, as today, and the queue would be empty. `build-all.ts` then has nothing to time, so the Build job would still pass or fail on the builders' own timing; the main fixture test runs the real `bun --filter '*' build` in a fixture workspace of two CLIs, one of which builds two seconds later and whose absence the other's `--version` detects, so it would catch the change of behaviour.
- The Build job now runs the five timings after the builds, sequentially; with one to five rounds each that adds a few seconds at most.
- A request written by a package that later fails its build is never read, because a failed build command times nothing.
- None open.
